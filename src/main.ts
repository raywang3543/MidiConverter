import * as Tone from 'tone'
import midiPkg from '@tonejs/midi'
import type { Midi as MidiType } from '@tonejs/midi'
const { Midi } = midiPkg
import {
  parseAuto,
  parseAbc,
  serialize,
  serializeCompressed,
  serializeAbc,
  validate,
  getAllNotes,
  getPartCount,
  getPartInfo,
  getMeasureCount,
  type Score,
} from 'musicxml-io'
import { exportMidiWithTimingMap } from 'musicxml-io/midi'
import type { TimingSidecar } from 'musicxml-io'
import { OP_GROUPS, normalizeResult, type OpContext, type OpDef, type FieldDef } from './editor-ops'

// ---- DOM helpers ----
function el<T extends Element>(id: string): T {
  const node = document.getElementById(id)
  if (!node) throw new Error(`Missing element #${id}`)
  return node as unknown as T
}

const sourceArea = el<HTMLElement>('sourceArea')
const fileBar = el<HTMLElement>('fileBar')
const playerCard = el<HTMLElement>('playerCard')
const dropzone = el<HTMLButtonElement>('dropzone')
const fileInput = el<HTMLInputElement>('fileInput')
const errorMsg = el<HTMLElement>('errorMsg')
const validationMsg = el<HTMLElement>('validationMsg')
const validationWarning = el<HTMLElement>('validationWarning')
const changeBtn = el<HTMLButtonElement>('changeBtn')

const scoreTitle = el<HTMLElement>('scoreTitle')
const fileName = el<HTMLElement>('fileName')
const infoParts = el<HTMLElement>('infoParts')
const infoMeasures = el<HTMLElement>('infoMeasures')
const infoNotes = el<HTMLElement>('infoNotes')
const infoFormat = el<HTMLElement>('infoFormat')

const baseCanvas = el<HTMLCanvasElement>('rollBase')
const playCanvas = el<HTMLCanvasElement>('rollPlay')
const playBtn = el<HTMLButtonElement>('playBtn')
const playIcon = el<SVGElement>('playIcon')
const stopBtn = el<HTMLButtonElement>('stopBtn')
const seekEl = el<HTMLInputElement>('seek')
const timeNow = el<HTMLElement>('timeNow')
const timeTotal = el<HTMLElement>('timeTotal')
const rateSelect = el<HTMLSelectElement>('rateSelect')
const timbreSelect = el<HTMLSelectElement>('timbreSelect')
const volumeEl = el<HTMLInputElement>('volume')
const downloadBtn = el<HTMLButtonElement>('downloadBtn')
const downloadScoreBtn = el<HTMLButtonElement>('downloadScoreBtn')

// ---- Editor DOM ----
const advancedTools = el<HTMLDetailsElement>('advancedTools')
const editPart = el<HTMLSelectElement>('editPart')
const editMeasure = el<HTMLSelectElement>('editMeasure')
const editNote = el<HTMLSelectElement>('editNote')
const editVoice = el<HTMLInputElement>('editVoice')
const editStaff = el<HTMLInputElement>('editStaff')
const editPosition = el<HTMLInputElement>('editPosition')
const editStep = el<HTMLSelectElement>('editStep')
const editAlter = el<HTMLSelectElement>('editAlter')
const editOctave = el<HTMLInputElement>('editOctave')
const editPitchPreview = el<HTMLElement>('editPitchPreview')
const editStatus = el<HTMLElement>('editStatus')
const editGroups = el<HTMLElement>('editGroups')
const editDirty = el<HTMLElement>('editDirty')
const saveFormat = el<HTMLSelectElement>('saveFormat')
const saveBtn = el<HTMLButtonElement>('saveBtn')

// ---- State ----
let score: Score | null = null
let midiBytes: Uint8Array | null = null
let sidecar: TimingSidecar | null = null
let midi: MidiType | null = null
let sourceName = ''
let sourceFormat: 'xml' | 'mxl' | 'abc' = 'xml'
let durationSec = 0
// 校验存在 error 时为 true：仍可试听，但禁止下载，避免导出与原谱不一致的 MIDI
let exportBlocked = false
// 编辑状态
let undoStack: Score[] = []
let editStatusTimer = 0

let synth: Tone.PolySynth<Tone.Synth> | null = null
let drum: Tone.MembraneSynth | null = null
let scheduled = false
let rate = 1
let rafId = 0
let playing = false
let seeking = false

const PLAY_PATH = 'M8 5v14l11-7z'
const PAUSE_PATH = 'M6 5h4v14H6zM14 5h4v14h-4z'

function fmtTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) sec = 0
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

function safeTitle(s: Score): string {
  const m = s.metadata
  return m.workTitle || m.movementTitle || '未命名乐谱'
}

function showError(message: string) {
  errorMsg.textContent = message
  errorMsg.hidden = false
}

function clearError() {
  errorMsg.textContent = ''
  errorMsg.hidden = true
}

// ---- File loading ----
// 格式按文件内容判断，不依赖扩展名：拖拽或改名不会走错解析器。
const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04]
const MUSICXML_ROOT = /<(?:[A-Za-z0-9_.-]+:)?score-(?:partwise|timewise)\b/
// ABC 记谱以 X: 字段开头（其前可有 BOM、空行与 % 注释）；缺少 X: 时至少要有 K: 调号字段
const ABC_HEADER = /^(?:\uFEFF)?(?:\s*%[^\n]*\n|\s*\n)*\s*X:/
const ABC_FIELD = /(?:^|\n)\s*[XK]:\s*\S/

function isZip(buf: Uint8Array): boolean {
  return ZIP_MAGIC.every((byte, i) => buf[i] === byte)
}

function looksLikeAbc(text: string): boolean {
  return ABC_HEADER.test(text) || ABC_FIELD.test(text)
}

type ParsedScore = { score: Score; format: string; key: 'xml' | 'mxl' | 'abc' }

function parseBytes(buf: Uint8Array): ParsedScore {
  // .mxl 是 ZIP 容器，用魔数判断
  if (isZip(buf)) return { score: parseAuto(buf), format: 'MusicXML (.mxl 压缩)', key: 'mxl' }
  const text = new TextDecoder('utf-8').decode(buf)
  if (MUSICXML_ROOT.test(text)) return { score: parseAuto(text), format: 'MusicXML (.xml)', key: 'xml' }
  if (looksLikeAbc(text)) return { score: parseAbc(text), format: 'ABC notation', key: 'abc' }
  // 两者都不像：交给 parseAuto 抛出明确的错误，避免把普通文本当成空乐谱
  return { score: parseAuto(text), format: 'MusicXML (.xml)', key: 'xml' }
}

async function parseFile(file: File): Promise<ParsedScore> {
  return parseBytes(new Uint8Array(await file.arrayBuffer()))
}

// ---- Editor helpers ----
function setEditStatus(message: string, kind: 'ok' | 'err' | 'warn') {
  window.clearTimeout(editStatusTimer)
  editStatus.textContent = message
  editStatus.className = `edit-status ${kind}`
  editStatus.hidden = false
  editStatusTimer = window.setTimeout(() => { editStatus.hidden = true }, 6000)
}

function syncEditActions() {
  const dirty = undoStack.length > 0
  saveBtn.disabled = !dirty
  editDirty.hidden = !dirty
}

function currentPitch() {
  return {
    step: editStep.value as 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B',
    alter: Number(editAlter.value) || 0,
    octave: Number(editOctave.value) || 4,
  }
}

function updatePitchPreview() {
  const alter = Number(editAlter.value) || 0
  const sign = alter < 0 ? '♭'.repeat(-alter) : alter > 0 ? '♯'.repeat(alter) : ''
  editPitchPreview.textContent = `${editStep.value}${sign}${editOctave.value || '4'}`
}

// 用 partIndex / measureIndex 定位当前音符列表（只含非休止音符，匹配 noteIndex 语义）
function notesInMeasure(s: Score, partIndex: number, measureIndex: number) {
  const part = s.parts[partIndex]
  const measure = part?.measures[measureIndex]
  if (!measure) return [] as Array<{ noteIndex: number; label: string; voice: string; staff: number; position: number }>
  let idx = 0
  let position = 0
  const list: Array<{ noteIndex: number; label: string; voice: string; staff: number; position: number }> = []
  for (const entry of measure.entries) {
    if (entry.type === 'note' && !entry.rest) {
      const p = entry.pitch
      const name = p ? `${p.step}${p.alter ? (p.alter > 0 ? '♯' : '♭') : ''}${p.octave}` : '无音高'
      const notePos = entry.chord ? Math.max(0, position - (entry.duration || 0)) : position
      list.push({
        noteIndex: idx, label: `#${idx + 1} ${name} (${entry.noteType ?? `${entry.duration}div`})`,
        voice: entry.voice ?? '1', staff: entry.staff ?? 1, position: notePos,
      })
      idx++
    }
    if (entry.type === 'note' && !entry.chord) position += entry.duration
    else if (entry.type === 'backup') position -= entry.duration
    else if (entry.type === 'forward') position += entry.duration
  }
  return list
}

function selectedContext(s: Score): OpContext | null {
  const partIndex = Number(editPart.value)
  const measureIndex = Number(editMeasure.value)
  const part = s.parts[partIndex]
  const measure = part?.measures[measureIndex]
  if (!part || !measure) return null
  const noteList = notesInMeasure(s, partIndex, measureIndex)
  const noteIndex = noteList.length ? Number(editNote.value) : -1
  const picked = noteList[noteIndex] ?? null
  return {
    partIndex,
    partId: part.id,
    measureIndex,
    measureNumber: measure.number,
    noteIndex,
    note: picked ? (() => {
      let idx = 0
      for (const e of measure.entries) {
        if (e.type === 'note' && !e.rest) {
          if (idx === noteIndex) return e
          idx++
        }
      }
      return null
    })() : null,
    voice: picked?.voice || editVoice.value.trim() || '1',
    staff: picked?.staff ?? (Number(editStaff.value) || 1),
    position: picked ? picked.position : (Number(editPosition.value) || 0),
    pitch: currentPitch(),
  }
}

function populateParts(s: Score) {
  editPart.innerHTML = ''
  s.parts.forEach((part, i) => {
    const info = getPartInfo(s, part.id)
    const opt = document.createElement('option')
    opt.value = String(i)
    opt.textContent = `${i + 1}. ${info?.name || part.id}`
    editPart.appendChild(opt)
  })
  populateMeasures(s)
}

function populateMeasures(s: Score) {
  const part = s.parts[Number(editPart.value)]
  editMeasure.innerHTML = ''
  if (!part) return
  part.measures.forEach((m, i) => {
    const opt = document.createElement('option')
    opt.value = String(i)
    opt.textContent = `第 ${m.number} 小节`
    editMeasure.appendChild(opt)
  })
  populateNotes(s)
}

function populateNotes(s: Score) {
  const list = notesInMeasure(s, Number(editPart.value), Number(editMeasure.value))
  editNote.innerHTML = ''
  if (!list.length) {
    const opt = document.createElement('option')
    opt.value = ''
    opt.textContent = '（本小节没有音符）'
    editNote.appendChild(opt)
    editNote.disabled = true
    return
  }
  editNote.disabled = false
  list.forEach(item => {
    const opt = document.createElement('option')
    opt.value = String(item.noteIndex)
    opt.textContent = item.label
    editNote.appendChild(opt)
  })
  syncTargetFields(s)
}

function syncTargetFields(s: Score) {
  const ctx = selectedContext(s)
  if (!ctx) return
  editVoice.value = ctx.voice
  editStaff.value = String(ctx.staff)
  editPosition.value = String(ctx.position)
  // 选中音符时，把音高栏同步为该音符音高，方便"改音高/加和弦"直接微调
  if (ctx.note?.pitch) {
    editStep.value = ctx.note.pitch.step
    editAlter.value = String(ctx.note.pitch.alter ?? 0)
    editOctave.value = String(ctx.note.pitch.octave)
    updatePitchPreview()
  }
  refreshOpAvailability(ctx)
}

function refreshOpAvailability(ctx: OpContext) {
  for (const row of editGroups.querySelectorAll<HTMLElement>('.op-row')) {
    const btn = row.querySelector<HTMLButtonElement>('.op-run')
    if (!btn) continue
    const needs = btn.dataset.needs
    let disabled = false
    if (needs === 'note') disabled = ctx.noteIndex < 0
    if (needs === 'measure') disabled = ctx.measureIndex < 0
    if (needs === 'part') disabled = ctx.partIndex < 0
    btn.disabled = disabled
    btn.title = disabled ? '请先在上方选择有效的目标' : ''
  }
}

function renderEditorGroups() {
  editGroups.innerHTML = ''
  for (const group of OP_GROUPS) {
    const details = document.createElement('details')
    details.className = 'edit-group'
    const summary = document.createElement('summary')
    summary.textContent = group.title
    details.appendChild(summary)

    const list = document.createElement('div')
    list.className = 'op-list'
    for (const op of group.ops) list.appendChild(renderOpRow(op))
    details.appendChild(list)
    editGroups.appendChild(details)
  }
}

function renderOpRow(op: OpDef): HTMLElement {
  const row = document.createElement('div')
  row.className = 'op-row'
  row.dataset.op = op.id

  const label = document.createElement('div')
  label.className = 'op-label'
  label.textContent = op.label
  if (op.hint) {
    const small = document.createElement('small')
    small.textContent = op.hint
    label.appendChild(small)
  }
  row.appendChild(label)

  for (const field of op.fields) row.appendChild(renderField(field))

  const run = document.createElement('button')
  run.type = 'button'
  run.className = 'op-run'
  run.textContent = '执行'
  run.setAttribute('aria-label', op.label)
  run.dataset.run = op.id
  if (op.needs) run.dataset.needs = op.needs
  row.appendChild(run)
  return row
}

function renderField(field: FieldDef): HTMLElement {
  const wrap = document.createElement('label')
  wrap.className = 'op-field'
  const name = document.createElement('span')
  name.textContent = field.label
  wrap.appendChild(name)

  let input: HTMLInputElement | HTMLSelectElement
  if (field.kind === 'select') {
    const sel = document.createElement('select')
    for (const [value, text] of field.options ?? []) {
      const opt = document.createElement('option')
      opt.value = value
      opt.textContent = text
      sel.appendChild(opt)
    }
    if (field.def !== undefined) sel.value = String(field.def)
    input = sel
  } else if (field.kind === 'check') {
    const chk = document.createElement('input')
    chk.type = 'checkbox'
    chk.checked = Boolean(field.def)
    input = chk
  } else {
    const inp = document.createElement('input')
    if (field.kind === 'num') {
      inp.type = 'number'
      if (field.min !== undefined) inp.min = String(field.min)
      if (field.max !== undefined) inp.max = String(field.max)
      inp.value = String(field.def ?? 0)
    } else if (field.kind === 'color') {
      inp.type = 'color'
      inp.value = String(field.def ?? '#FF0000')
    } else {
      inp.type = 'text'
      inp.value = String(field.def ?? '')
    }
    input = inp
  }
  input.dataset.key = field.key
  input.dataset.fieldKind = field.kind
  wrap.appendChild(input)
  return wrap
}

function readOpValues(row: HTMLElement): Record<string, unknown> {
  const values: Record<string, unknown> = {}
  for (const input of row.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-key]')) {
    const kind = input.dataset.fieldKind
    const key = input.dataset.key!
    if (kind === 'check') values[key] = (input as HTMLInputElement).checked
    else if (kind === 'num') values[key] = Number(input.value)
    else values[key] = input.value
  }
  return values
}

// 应用一次编辑，随后完整刷新派生状态（Score → MIDI / 校验 / 信息 / 卷帘 / 时间轴）
function applyEdit(opId: string, values: Record<string, unknown>) {
  if (!score) return
  const op = OP_GROUPS.flatMap(g => g.ops).find(o => o.id === opId)
  if (!op) return
  const ctx = selectedContext(score)
  if (!ctx) return

  const result = normalizeResult(op.run(score, ctx, values))
  if (!result.score) {
    setEditStatus(`操作失败：${result.error}`, 'err')
    return
  }

  undoStack.push(score)
  score = result.score
  syncEditActions()

  const opLabel = op.label
  refreshDerived()
  setEditStatus(`已执行「${opLabel}」`, 'ok')
  populateParts(score)
}

// 编辑或载入后统一刷新所有派生数据
function refreshDerived() {
  if (!score) return
  stopPlayback()

  const result = validate(score)
  const notes = getAllNotes(score).length
  const measures = getMeasureCount(score)
  const parts = getPartCount(score)
  const hasErrors = result.errors.length > 0
  const isEmpty = notes === 0
  exportBlocked = hasErrors || isEmpty

  const title = score.metadata.workTitle || score.metadata.movementTitle || sourceName
  scoreTitle.textContent = scoreTitle.title = title
  fileName.textContent = fileName.title = sourceName
  fileName.hidden = sourceName === title
  infoParts.textContent = String(parts)
  infoMeasures.textContent = String(measures)
  infoNotes.textContent = String(notes)

  let blockingMessage = ''
  if (isEmpty) {
    blockingMessage = '乐谱没有音符，无法导出。'
  } else if (hasErrors) {
    blockingMessage = `乐谱有 ${result.errors.length} 处错误，无法导出 MIDI。第一处：${result.errors[0].message}`
  }

  const warning = result.warnings[0]
  validationWarning.textContent = warning ? `乐谱有 ${result.warnings.length} 条校验提示。第一条：${warning.message}` : ''
  validationWarning.hidden = !warning

  let hasPlayableNotes = false
  try {
    const exported = exportMidiWithTimingMap(score, { defaultTempo: 120 })
    midiBytes = exported.midi
    sidecar = exported.sidecar
    durationSec = sidecar.durationSec
    midi = new Midi(midiBytes)
    durationSec = Math.max(durationSec, midi.duration)
    timeTotal.textContent = fmtTime(durationSec)
    hasPlayableNotes = midi.tracks.some((track) => track.notes.length > 0)
  } catch (err) {
    midiBytes = null
    sidecar = null
    midi = null
    exportBlocked = true
    blockingMessage ||= `MIDI 生成失败：${err instanceof Error ? err.message : String(err)}`
  }

  validationMsg.textContent = blockingMessage
  validationMsg.hidden = !blockingMessage
  downloadBtn.disabled = exportBlocked
  downloadScoreBtn.disabled = isEmpty
  playerCard.hidden = !hasPlayableNotes
  if (!hasPlayableNotes) return
  buildSchedule()
  drawRoll()
}

// 按目标格式序列化当前 Score（source = 保持原格式）
function serializeCurrent(target: string): { bytes: BlobPart; ext: string; mime: string } | null {
  if (!score) return null
  const fmt = target === 'source' ? sourceFormat : target
  if (fmt === 'abc') {
    return { bytes: serializeAbc(score), ext: '.abc', mime: 'text/plain;charset=utf-8' }
  }
  if (fmt === 'mxl') {
    const compressed = serializeCompressed(score)
    return { bytes: compressed as unknown as BlobPart, ext: '.mxl', mime: 'application/vnd.recordare.musicxml' }
  }
  return { bytes: serialize(score), ext: '.xml', mime: 'application/vnd.recordare.musicxml+xml' }
}

function baseSourceName(): string {
  return sourceName.replace(/\.[^.]+$/, '') || safeTitle(score!) || 'score'
}

// 共用的下载实现：两个下载按钮走完全相同的 blob + a.download 路径
function triggerDownload(bytes: BlobPart, mime: string, filename: string) {
  const blob = new Blob([bytes], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function downloadScore(target: string) {
  const out = serializeCurrent(target)
  if (!out) return
  const suffix = target === 'source' ? out.ext : `-edited${out.ext}`
  triggerDownload(out.bytes, out.mime, `${baseSourceName()}${suffix}`)
}

function undoEdit() {
  if (!score || undoStack.length === 0) return
  score = undoStack.pop()!
  syncEditActions()
  refreshDerived()
  populateParts(score)
  setEditStatus('已撤销上一步操作', 'ok')
}

// 文件与分享链接共用同一段装载逻辑
function showLoaded(parsed: ParsedScore, name: string) {
  const focusWasOnDropzone = document.activeElement === dropzone
  score = parsed.score
  sourceName = name
  sourceFormat = parsed.key
  undoStack = []
  syncEditActions()
  saveFormat.value = 'source'
  editStatus.hidden = true

  clearError()
  dropzone.hidden = true
  fileBar.hidden = false
  advancedTools.open = false
  advancedTools.hidden = false
  refreshDerived()
  infoFormat.textContent = parsed.format
  populateParts(score)
  if (focusWasOnDropzone) (downloadBtn.disabled ? changeBtn : downloadBtn).focus()
}

function showLoadFailure(message: string) {
  const focusWasInFileBar = fileBar.contains(document.activeElement)
  stopPlayback()
  score = null
  midiBytes = null
  sidecar = null
  midi = null
  exportBlocked = true
  downloadBtn.disabled = true
  downloadScoreBtn.disabled = true
  saveBtn.disabled = true
  fileBar.hidden = true
  playerCard.hidden = true
  validationMsg.hidden = true
  advancedTools.hidden = true
  dropzone.hidden = false
  showError(message)
  if (focusWasInFileBar) dropzone.focus()
}

async function loadFile(file: File) {
  clearError()
  stopPlayback()
  try {
    if (file.size > 25 * 1024 * 1024) throw new Error('文件超过 25 MB，请换一个更小的乐谱。')
    showLoaded(await parseFile(file), file.name)
  } catch (err) {
    showLoadFailure(`解析失败：${err instanceof Error ? err.message : String(err)}。请确认文件是有效的 MusicXML 或 ABC 乐谱。`)
  }
}

// MCP create_editor_link 生成的分享链接：乐谱压缩后放在 #score= 中，不上传服务器。
async function inflateBase64Url(encoded: string): Promise<string> {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(encoded.length / 4) * 4, '=')
  const bytes = Uint8Array.from(atob(padded), (ch) => ch.charCodeAt(0))
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return await new Response(stream).text()
}

async function loadFromHash() {
  const hash = location.hash.replace(/^#/, '')
  if (!hash) return
  const encoded = new URLSearchParams(hash).get('score')
  if (!encoded) return
  try {
    const payload = JSON.parse(await inflateBase64Url(encoded)) as {
      v: number; format: string; name: string; data: string
    }
    if (payload.v !== 1 || !['xml', 'mxl', 'abc'].includes(payload.format) || typeof payload.data !== 'string') {
      throw new Error('链接中的乐谱版本或格式不受支持。')
    }
    let bytes: Uint8Array
    if (payload.format === 'mxl') {
      bytes = Uint8Array.from(atob(payload.data), (ch) => ch.charCodeAt(0))
    } else {
      bytes = new TextEncoder().encode(payload.data)
    }
    showLoaded(parseBytes(bytes), payload.name || '分享的乐谱')
  } catch (err) {
    showLoadFailure(`从链接载入乐谱失败：${err instanceof Error ? err.message : String(err)}。`)
  }
}

// ---- Playback ----
function ensureSynths() {
  if (synth) return
  const type = timbreSelect.value as 'sine' | 'triangle' | 'square' | 'sawtooth'
  synth = new Tone.PolySynth({
    voice: Tone.Synth,
    maxPolyphony: 64,
    options: {
      oscillator: { type },
      envelope: { attack: 0.01, decay: 0.2, sustain: 0.3, release: 0.9 },
    },
  }).toDestination()
  drum = new Tone.MembraneSynth().toDestination()
  synth.volume.value = -8
  drum.volume.value = -6
}

// transport.seconds is real audio time (independent of bpm), so tempo scaling
// is done by dividing each note's score-time position by `rate` at schedule time.
function buildSchedule() {
  if (!midi) return
  const transport = Tone.getTransport()
  transport.cancel(0)
  transport.seconds = 0

  for (const track of midi.tracks) {
    const isDrum = track.instrument.percussion
    for (const note of track.notes) {
      transport.scheduleOnce((time) => {
        if (isDrum) {
          drum?.triggerAttackRelease(note.name, Math.min(note.duration, 0.3) / rate, time, Math.max(0.05, note.velocity))
        } else {
          synth?.triggerAttackRelease(note.name, Math.max(0.02, note.duration) / rate, time, Math.max(0.05, note.velocity))
        }
      }, note.time / rate)
    }
  }
  scheduled = true
}

// Convert real transport seconds to musical/score seconds.
function scoreSeconds(): number {
  return Tone.getTransport().seconds * rate
}

function setPlayIcon(isPlaying: boolean) {
  playIcon.innerHTML = `<path d="${isPlaying ? PAUSE_PATH : PLAY_PATH}" />`
  playBtn.setAttribute('aria-label', isPlaying ? '暂停' : '播放')
}

async function togglePlay() {
  if (!midi) return
  await Tone.start()
  ensureSynths()

  const transport = Tone.getTransport()
  if (playing) {
    transport.pause()
    playing = false
    setPlayIcon(false)
    return
  }

  if (!scheduled) buildSchedule()
  transport.start()
  playing = true
  setPlayIcon(true)
  startTicker()
}

function stopPlayback() {
  const transport = Tone.getTransport()
  transport.stop()
  transport.cancel(0)
  scheduled = false
  playing = false
  setPlayIcon(false)
  if (rafId) cancelAnimationFrame(rafId)
  rafId = 0
  timeNow.textContent = '0:00'
  seekEl.value = '0'
  drawPlayhead(0)
}

function startTicker() {
  if (rafId) cancelAnimationFrame(rafId)
  const tick = () => {
    if (playing) {
      const sec = Math.min(scoreSeconds(), durationSec)
      if (scoreSeconds() >= durationSec) {
        stopPlayback()
        return
      }
      if (!seeking) {
        timeNow.textContent = fmtTime(sec)
        seekEl.value = String(Math.min(1000, Math.round((sec / Math.max(0.001, durationSec)) * 1000)))
        drawPlayhead(sec)
      }
    }
    rafId = requestAnimationFrame(tick)
  }
  rafId = requestAnimationFrame(tick)
}

// ---- Piano roll ----
function sizeCanvas(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const dpr = window.devicePixelRatio || 1
  const rect = canvas.getBoundingClientRect()
  canvas.width = Math.max(1, Math.round(rect.width * dpr))
  canvas.height = Math.max(1, Math.round(rect.height * dpr))
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  return ctx
}

// 卷帘音域按乐谱实际音高自适应：两侧各留 2 个半音，跨度至少 24 个半音，限制在 0–127
const PITCH_MIN = 0
const PITCH_MAX = 127
const PITCH_PAD = 2
const MIN_PITCH_SPAN = 24
const FALLBACK_RANGE = { lo: 21, hi: 108 }

function computePitchRange(): { lo: number; hi: number } {
  let lo = Infinity
  let hi = -Infinity
  for (const track of midi?.tracks ?? []) {
    for (const note of track.notes) {
      if (note.midi < lo) lo = note.midi
      if (note.midi > hi) hi = note.midi
    }
  }
  if (!isFinite(lo) || !isFinite(hi)) return FALLBACK_RANGE

  lo = Math.max(PITCH_MIN, lo - PITCH_PAD)
  hi = Math.min(PITCH_MAX, hi + PITCH_PAD)
  const missing = MIN_PITCH_SPAN - (hi - lo + 1)
  if (missing > 0) {
    hi = Math.min(PITCH_MAX, hi + Math.ceil(missing / 2))
    lo = Math.max(PITCH_MIN, lo - Math.floor(missing / 2))
    // 触到 0 或 127 后从另一侧补足
    if (hi - lo + 1 < MIN_PITCH_SPAN) {
      if (hi === PITCH_MAX) lo = Math.max(PITCH_MIN, hi - MIN_PITCH_SPAN + 1)
      else hi = Math.min(PITCH_MAX, lo + MIN_PITCH_SPAN - 1)
    }
  }
  return { lo, hi }
}

function drawRoll() {
  if (!midi || playerCard.hidden) return
  const ctx = sizeCanvas(baseCanvas)
  const w = baseCanvas.getBoundingClientRect().width
  const h = baseCanvas.getBoundingClientRect().height
  ctx.clearRect(0, 0, w, h)

  const { lo: pitchLo, hi: pitchHi } = computePitchRange()
  const pitchSpan = pitchHi - pitchLo + 1

  // Horizontal guides on every C
  ctx.strokeStyle = 'rgba(152, 164, 182, 0.10)'
  ctx.lineWidth = 1
  for (let p = Math.ceil(pitchLo / 12) * 12; p <= pitchHi; p += 12) {
    const y = h - ((p - pitchLo) / pitchSpan) * h
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(w, y)
    ctx.stroke()
  }
  // Vertical time guides
  const bars = 8
  for (let i = 1; i < bars; i++) {
    const x = (i / bars) * w
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, h)
    ctx.stroke()
  }

  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#5b8cff'
  ctx.fillStyle = accent
  for (const track of midi.tracks) {
    for (const note of track.notes) {
      const x = (note.time / Math.max(0.001, durationSec)) * w
      const nw = Math.max(1.2, (note.duration / Math.max(0.001, durationSec)) * w)
      const y = h - ((note.midi - pitchLo) / pitchSpan) * h
      const nh = Math.max(1.5, h / pitchSpan - 0.4)
      ctx.globalAlpha = track.instrument.percussion ? 0.55 : 0.75
      ctx.fillRect(x, y - nh, nw, nh)
    }
  }
  ctx.globalAlpha = 1
  drawPlayhead(scoreSeconds())
}

function drawPlayhead(sec: number) {
  const ctx = sizeCanvas(playCanvas)
  const w = playCanvas.getBoundingClientRect().width
  const h = playCanvas.getBoundingClientRect().height
  ctx.clearRect(0, 0, w, h)
  if (!midi) return
  const x = (sec / Math.max(0.001, durationSec)) * w
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#5b8cff'
  ctx.strokeStyle = accent
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(x, 0)
  ctx.lineTo(x, h)
  ctx.stroke()
}

// ---- Events ----
dropzone.addEventListener('click', () => fileInput.click())
changeBtn.addEventListener('click', () => fileInput.click())

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0]
  if (file) void loadFile(file)
  fileInput.value = ''
})

for (const event of ['dragenter', 'dragover']) {
  sourceArea.addEventListener(event, (e) => {
    e.preventDefault()
    sourceArea.classList.add('dragover')
  })
}
sourceArea.addEventListener('dragleave', (e) => {
  if (e.relatedTarget instanceof Node && sourceArea.contains(e.relatedTarget)) return
  sourceArea.classList.remove('dragover')
})
sourceArea.addEventListener('drop', (e) => {
  e.preventDefault()
  sourceArea.classList.remove('dragover')
  const file = e.dataTransfer?.files?.[0]
  if (file) void loadFile(file)
})

playBtn.addEventListener('click', () => void togglePlay())
stopBtn.addEventListener('click', stopPlayback)

function seekToSelection() {
  if (!midi) return
  const scoreSec = (Number(seekEl.value) / 1000) * durationSec
  Tone.getTransport().seconds = scoreSec / rate
  timeNow.textContent = fmtTime(scoreSec)
  drawPlayhead(scoreSec)
}

seekEl.addEventListener('pointerdown', () => { seeking = true })
seekEl.addEventListener('pointerup', () => {
  seeking = false
  seekToSelection()
})
seekEl.addEventListener('pointercancel', () => { seeking = false })
seekEl.addEventListener('input', () => {
  if (!seeking) seekToSelection()
})

rateSelect.addEventListener('change', () => {
  rate = Number(rateSelect.value) || 1
  if (!midi) return
  const wasPlaying = playing
  const scoreSec = scoreSeconds()
  stopPlayback()
  buildSchedule()
  Tone.getTransport().seconds = scoreSec / rate
  timeNow.textContent = fmtTime(Math.min(scoreSec, durationSec))
  drawPlayhead(Math.min(scoreSec, durationSec))
  if (wasPlaying) {
    void Tone.start().then(() => {
      Tone.getTransport().start()
      playing = true
      setPlayIcon(true)
      startTicker()
    })
  }
})

timbreSelect.addEventListener('change', () => {
  if (!synth) return
  synth.set({ oscillator: { type: timbreSelect.value as 'sine' | 'triangle' | 'square' | 'sawtooth' } })
})

volumeEl.addEventListener('input', () => {
  const v = Number(volumeEl.value)
  Tone.getDestination().volume.value = v === 0 ? -Infinity : 20 * Math.log10(v / 100)
})

downloadBtn.addEventListener('click', () => {
  if (!midiBytes || exportBlocked) return
  triggerDownload(midiBytes as BlobPart, 'audio/midi', `${baseSourceName()}.mid`)
})

// 新增的"下载乐谱文件"按钮：与原 MIDI 按钮走完全相同的下载路径
downloadScoreBtn.addEventListener('click', () => downloadScore('source'))

// ---- Editor events ----
editPart.addEventListener('change', () => { if (score) populateMeasures(score) })
editMeasure.addEventListener('change', () => { if (score) populateNotes(score) })
editNote.addEventListener('change', () => { if (score) syncTargetFields(score) })
for (const input of [editVoice, editStaff, editPosition]) {
  input.addEventListener('change', () => {
    if (!score) return
    const ctx = selectedContext(score)
    if (ctx) refreshOpAvailability(ctx)
  })
}
for (const input of [editStep, editAlter, editOctave]) {
  input.addEventListener('input', updatePitchPreview)
}

// 操作按钮统一委托
editGroups.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.op-run')
  if (!btn || btn.disabled) return
  const row = btn.closest<HTMLElement>('.op-row')
  if (!row) return
  applyEdit(btn.dataset.run!, readOpValues(row))
})

saveBtn.addEventListener('click', () => {
  if (!score || undoStack.length === 0) return
  downloadScore(saveFormat.value)
  undoStack = []
  syncEditActions()
  setEditStatus('已导出乐谱', 'ok')
})

// 暴露撤销入口（Ctrl/Cmd+Z），避免误操作后无法恢复
window.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return
  const target = e.target as HTMLElement
  if (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA') return
  if (undoStack.length === 0) return
  e.preventDefault()
  undoEdit()
})

window.addEventListener('hashchange', () => { void loadFromHash() })

window.addEventListener('resize', () => {
  if (midi) drawRoll()
})

renderEditorGroups()
updatePitchPreview()
void loadFromHash()
