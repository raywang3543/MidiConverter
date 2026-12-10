// MidiConverter 的 MCP 核心层：乐谱的解析、校验、查询、转换、编辑与分享链接。
// 与前端共用同一套 musicxml-io 与 editor-ops，保证 MCP 工具与界面的行为一致。
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { deflateRawSync } from 'node:zlib'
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
  type NoteEntry,
  type Pitch,
} from 'musicxml-io'
import { exportMidiWithTimingMap } from 'musicxml-io/midi'
import { OP_GROUPS, normalizeResult, type OpContext, type FieldDef } from '../src/editor-ops'

export type ScoreFormat = 'xml' | 'mxl' | 'abc'

/** 乐谱来源三选一：内联文本、本地文件路径、文件内容的 base64。 */
export interface ScoreInput {
  score?: string
  path?: string
  base64?: string
}

export interface LoadedScore {
  score: Score
  format: ScoreFormat
  name: string
}

export interface SharedPayload {
  v: 1
  format: ScoreFormat
  name: string
  // xml / abc 为 UTF-8 文本；mxl 为 ZIP 内容的 base64
  data: string
}

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04]
const MUSICXML_ROOT = /<(?:[A-Za-z0-9_.-]+:)?score-(?:partwise|timewise)\b/
const ABC_HEADER = /^(?:\uFEFF)?(?:\s*%[^\n]*\n|\s*\n)*\s*X:/
const ABC_FIELD = /(?:^|\n)\s*[XK]:\s*\S/

const isZip = (buf: Uint8Array) => ZIP_MAGIC.every((byte, i) => buf[i] === byte)
const looksLikeAbc = (text: string) => ABC_HEADER.test(text) || ABC_FIELD.test(text)

export const FORMAT_LABEL: Record<ScoreFormat, string> = {
  xml: 'MusicXML (.xml)',
  mxl: 'MusicXML (.mxl 压缩)',
  abc: 'ABC notation',
}

function toBytes(value: unknown): Buffer {
  if (typeof value === 'string') return Buffer.from(value, 'utf8')
  if (value instanceof Uint8Array) return Buffer.from(value)
  if (value instanceof ArrayBuffer) return Buffer.from(value)
  throw new Error(`无法处理序列化结果：${typeof value}`)
}

/** 读取并解析乐谱。格式按文件内容判断，不依赖扩展名。 */
export async function loadScore(input: ScoreInput): Promise<LoadedScore> {
  const sources = [input.score, input.path, input.base64].filter(Boolean)
  if (sources.length !== 1) {
    throw new Error('请在 score（乐谱文本）、path（本地文件路径）、base64（文件内容）中恰好提供一个。')
  }

  let bytes: Buffer
  let name = 'score'
  if (input.path) {
    bytes = await readFile(input.path)
    name = basename(input.path)
  } else if (input.base64) {
    bytes = Buffer.from(input.base64, 'base64')
  } else {
    bytes = Buffer.from(input.score!, 'utf8')
  }
  if (bytes.byteLength === 0) throw new Error('乐谱内容为空。')
  if (bytes.byteLength > 25 * 1024 * 1024) throw new Error('乐谱超过 25 MB，请换一个更小的文件。')

  let score: Score
  let format: ScoreFormat
  if (isZip(bytes)) {
    score = parseAuto(new Uint8Array(bytes))
    format = 'mxl'
  } else {
    const text = new TextDecoder('utf-8').decode(bytes)
    if (looksLikeAbc(text)) {
      score = parseAbc(text)
      format = 'abc'
    } else if (MUSICXML_ROOT.test(text)) {
      score = parseAuto(text)
      format = 'xml'
    } else {
      // 交给 parseAuto 抛出明确的错误，避免把普通文本当成空乐谱
      score = parseAuto(text)
      format = 'xml'
    }
  }
  return { score, format, name }
}

/** 把 LoadedScore 还原成可写入文件的文本 / base64。 */
export function serializeScore(loaded: LoadedScore): { data: string; text?: string; mime: string; ext: string } {
  if (loaded.format === 'abc') {
    const text = serializeAbc(loaded.score)
    return { data: Buffer.from(text, 'utf8').toString('base64'), text, mime: 'text/plain;charset=utf-8', ext: '.abc' }
  }
  if (loaded.format === 'mxl') {
    const compressed = toBytes(serializeCompressed(loaded.score))
    return { data: compressed.toString('base64'), mime: 'application/vnd.recordare.musicxml', ext: '.mxl' }
  }
  const text = toBytes(serialize(loaded.score)).toString('utf8')
  return { data: Buffer.from(text, 'utf8').toString('base64'), text, mime: 'application/vnd.recordare.musicxml+xml', ext: '.xml' }
}

/** 结构化校验结果，附带导出是否会被界面拦截。 */
export function validateScore(loaded: LoadedScore) {
  const result = validate(loaded.score)
  const notes = getAllNotes(loaded.score).length
  const errors = result.errors.map((e) => e.message)
  const warnings = result.warnings.map((w) => w.message)
  return {
    valid: errors.length === 0,
    exportable: errors.length === 0 && notes > 0,
    format: loaded.format,
    parts: getPartCount(loaded.score),
    measures: getMeasureCount(loaded.score),
    notes,
    errors,
    warnings,
    infos: result.infos.map((i) => i.message),
  }
}

/** 乐谱概览：标题、声部、小节、音符、时长。 */
export function scoreInfo(loaded: LoadedScore) {
  const score = loaded.score
  const meta = score.metadata ?? {}
  let durationSec = 0
  let midiIssue: string | undefined
  try {
    durationSec = exportMidiWithTimingMap(score, { defaultTempo: 120 }).sidecar.durationSec
  } catch (error) {
    midiIssue = error instanceof Error ? error.message : String(error)
  }
  return {
    name: loaded.name,
    title: meta.workTitle || meta.movementTitle || '未命名乐谱',
    format: FORMAT_LABEL[loaded.format],
    parts: score.parts.map((part, index) => ({ index, id: part.id, ...getPartInfo(score, part.id) })),
    measures: getMeasureCount(score),
    notes: getAllNotes(score).length,
    durationSec,
    midiIssue,
  }
}

export type ConvertTarget = 'midi' | 'xml' | 'mxl' | 'abc'
export const CONVERT_TARGETS: ConvertTarget[] = ['midi', 'xml', 'mxl', 'abc']

/** 转换为目标格式。文本格式同时返回 text，二进制格式返回 base64。 */
export function convertScore(loaded: LoadedScore, to: ConvertTarget) {
  if (to === 'midi') {
    const exported = exportMidiWithTimingMap(loaded.score, { defaultTempo: 120 })
    const bytes = toBytes(exported.midi)
    return {
      format: to,
      ext: '.mid',
      mime: 'audio/midi',
      bytes: bytes.byteLength,
      base64: bytes.toString('base64'),
      durationSec: exported.sidecar.durationSec,
    }
  }
  // 输出格式由目标决定，与输入格式无关
  if (to === 'xml') {
    const text = toBytes(serialize(loaded.score)).toString('utf8')
    return {
      format: to, ext: '.xml', mime: 'application/vnd.recordare.musicxml+xml',
      bytes: Buffer.byteLength(text), base64: Buffer.from(text, 'utf8').toString('base64'), text,
    }
  }
  if (to === 'mxl') {
    const bytes = toBytes(serializeCompressed(loaded.score))
    return {
      format: to, ext: '.mxl', mime: 'application/vnd.recordare.musicxml',
      bytes: bytes.byteLength, base64: bytes.toString('base64'),
    }
  }
  const text = serializeAbc(loaded.score)
  return {
    format: to, ext: '.abc', mime: 'text/plain;charset=utf-8',
    bytes: Buffer.byteLength(text), base64: Buffer.from(text, 'utf8').toString('base64'), text,
  }
}

function publicField(field: FieldDef) {
  return {
    key: field.key,
    label: field.label,
    kind: field.kind,
    default: field.def,
    options: field.options,
    min: field.min,
    max: field.max,
  }
}

/** 编辑操作清单，供 MCP 客户端了解每个操作的 id、参数与前置选中条件。 */
export function listOperations() {
  return OP_GROUPS.map((group) => ({
    title: group.title,
    operations: group.ops.map((op) => ({
      id: op.id,
      label: op.label,
      hint: op.hint,
      needs: op.needs,
      fields: op.fields.map(publicField),
    })),
  }))
}

export interface ContextInput {
  partIndex?: number
  measureIndex?: number
  noteIndex?: number
  voice?: string
  staff?: number
  position?: number
  pitch?: Pitch
}

/** 与界面 selectedContext 等价的上下文构造，不依赖 DOM。 */
export function notesInMeasure(score: Score, partIndex: number, measureIndex: number) {
  const part = score.parts[partIndex]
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
        noteIndex: idx,
        label: `#${idx + 1} ${name} (${entry.noteType ?? `${entry.duration}div`})`,
        voice: entry.voice ?? '1',
        staff: entry.staff ?? 1,
        position: notePos,
      })
      idx++
    }
    if (entry.type === 'note' && !entry.chord) position += entry.duration
    else if (entry.type === 'backup') position -= entry.duration
    else if (entry.type === 'forward') position += entry.duration
  }
  return list
}

export function buildContext(score: Score, input: ContextInput = {}): OpContext {
  const partIndex = input.partIndex ?? 0
  const part = score.parts[partIndex]
  if (!part) throw new Error(`没有声部 index=${partIndex}，当前共 ${score.parts.length} 个声部。`)
  const measureIndex = input.measureIndex ?? 0
  const measure = part.measures[measureIndex]
  if (!measure) throw new Error(`声部 ${part.id} 没有小节 index=${measureIndex}，共 ${part.measures.length} 小节。`)

  const list = notesInMeasure(score, partIndex, measureIndex)
  const noteIndex = input.noteIndex ?? (list.length ? 0 : -1)
  const picked = list[noteIndex] ?? null
  let note: NoteEntry | null = null
  if (picked) {
    let idx = 0
    for (const entry of measure.entries) {
      if (entry.type === 'note' && !entry.rest) {
        if (idx === noteIndex) { note = entry; break }
        idx++
      }
    }
  }
  return {
    partIndex,
    partId: part.id,
    measureIndex,
    measureNumber: measure.number,
    noteIndex,
    note,
    voice: picked?.voice || input.voice || '1',
    staff: picked?.staff ?? input.staff ?? 1,
    position: picked ? picked.position : (input.position ?? 0),
    pitch: input.pitch ?? note?.pitch ?? { step: 'C', alter: 0, octave: 4 },
  }
}

/** 应用一次编辑操作，返回新的 LoadedScore（原对象不变）。 */
export function applyOperation(
  loaded: LoadedScore,
  opId: string,
  values: Record<string, unknown>,
  context: ContextInput = {},
): { loaded: LoadedScore; id: string; label: string; context: OpContext } {
  const op = OP_GROUPS.flatMap((group) => group.ops).find((candidate) => candidate.id === opId)
  if (!op) {
    throw new Error(`未知操作 "${opId}"。请先调用 list_operations 查看可用 id。`)
  }
  const ctx = buildContext(loaded.score, context)
  if (op.needs === 'note' && ctx.noteIndex < 0) {
    throw new Error(`操作 "${opId}" 需要一个目标音符，但当前小节没有音符。`)
  }
  const result = normalizeResult(op.run(loaded.score, ctx, values))
  if (!result.score) throw new Error(`操作 "${opId}" 失败：${result.error ?? '未知错误'}`)
  return { loaded: { ...loaded, score: result.score }, id: op.id, label: op.label, context: ctx }
}

/** 将乐谱压缩进 URL fragment，数据只存在于链接里，不上传任何服务器。 */
export function createEditorLink(loaded: LoadedScore, baseUrl: string) {
  const serialized = serializeScore(loaded)
  const payload: SharedPayload = {
    v: 1,
    format: loaded.format,
    name: loaded.name,
    data: serialized.data,
  }
  const encoded = deflateRawSync(Buffer.from(JSON.stringify(payload), 'utf8'), { level: 9 }).toString('base64url')
  const url = `${baseUrl.replace(/\/+$/, '')}/#score=${encoded}`
  return {
    url,
    bytes: url.length,
    warning: url.length > 30000 ? '链接较长，部分聊天应用会截断；建议同时分享乐谱文件。' : undefined,
  }
}

const EXAMPLES: Record<string, { title: string; abc: string }> = {
  scale: {
    title: 'C 大调音阶',
    abc: 'X:1\nT:C Major Scale\nM:4/4\nL:1/4\nK:C\nC D E F|G A B c|',
  },
  twinkle: {
    title: '小星星',
    abc: 'X:1\nT:Twinkle Twinkle Little Star\nM:4/4\nL:1/4\nK:C\nC C G G|A A G2|F F E E|D D C2|G G F F|E E D2|G G F F|E E D2|C C G G|A A G2|F F E E|D D C2|',
  },
  canon: {
    title: '帕赫贝尔卡农（简化开头）',
    abc: 'X:1\nT:Pachelbel Canon (excerpt)\nM:4/4\nL:1/4\nK:D\nD2 F2|A2 B2|c2 A2|F2 A2|G2 E2|A2 B2|c2 d2|e2 c2|A2 E2|',
  },
}

export function getExample(id?: string) {
  if (!id) return Object.entries(EXAMPLES).map(([key, value]) => ({ id: key, title: value.title }))
  const example = EXAMPLES[id]
  if (!example) throw new Error(`没有示例 "${id}"。可用示例：${Object.keys(EXAMPLES).join(', ')}。`)
  return { id, title: example.title, score: example.abc }
}
