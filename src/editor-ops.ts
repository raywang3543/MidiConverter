// 乐谱编辑操作定义：数据驱动地生成编辑面板并绑定到 musicxml-io 的 operations。
import {
  addArticulation, addBeam, addBowing, addBreathMark, addCaesura, addChord,
  addCoda, addDaCapo, addDalSegno, addDynamics, addEnding, addFermata,
  addFingering, addFine, addGraceNote, addHarmony, addLyric, addOctaveShift,
  addOrnament, addPart, addPedal, addRehearsalMark, addRepeatBarline, addSegno,
  addSlur, addStringNumber, addTempo, addText, addTie, addToCoda, addVoice,
  addWedge, autoBeam, changeBarline, changeKey, changeNoteDuration, changeTime,
  clearColors, convertToGrace, copyNotes, copyNotesMultiMeasure, createTuplet,
  cutNotes, deleteMeasure, duplicatePart, insertClefChange, insertMeasure,
  insertNote, lowerAccidental, modifyDynamics, modifyTempo, moveNoteToStaff,
  pasteNotes, pasteNotesMultiMeasure, raiseAccidental, removeArticulation,
  removeBeam, removeBowing, removeBreathMark, removeCaesura, removeDynamics,
  removeEnding, removeFermata, removeFingering, removeGraceNote, removeHarmony,
  removeLyric, removeNote, removeOctaveShift, removeOrnament, removePart,
  removePedal, removeRepeatBarline, removeSlur, removeStringNumber, removeTempo,
  removeTie, removeTuplet, removeWedge, setColor, setNotePitch,
  setNotePitchBySemitone, setStaves, shiftNotePitch, stopOctaveShift, transpose,
  updateHarmony, updateLyric,
  type HarmonyKind, type NoteSelection, type MultiMeasureSelection,
} from 'musicxml-io'
import type { NoteEntry, OperationResult, Pitch, Score } from 'musicxml-io'

export type FieldKind = 'num' | 'text' | 'select' | 'check' | 'color'

export interface FieldDef {
  key: string
  label: string
  kind: FieldKind
  def?: string | number | boolean
  options?: [string, string][]
  min?: number
  max?: number
}

export interface OpContext {
  partIndex: number
  partId: string
  measureIndex: number
  measureNumber: string
  noteIndex: number
  note: NoteEntry | null
  voice: string
  staff: number
  position: number
  pitch: Pitch
}

export type OpResult = OperationResult<Score> | Score | { __opError: string }

export interface OpDef {
  id: string
  label: string
  hint?: string
  fields: FieldDef[]
  needs?: 'note' | 'part' | 'measure'
  run: (score: Score, ctx: OpContext, v: Record<string, unknown>) => OpResult
}

export interface OpGroup {
  title: string
  ops: OpDef[]
}

// ---- field builders ----
const num = (key: string, label: string, def: number, min?: number, max?: number): FieldDef =>
  ({ key, label, kind: 'num', def, min, max })
const txt = (key: string, label: string, def = ''): FieldDef =>
  ({ key, label, kind: 'text', def })
const sel = (key: string, label: string, options: [string, string][], def?: string): FieldDef =>
  ({ key, label, kind: 'select', options, def: def ?? options[0][0] })
const chk = (key: string, label: string, def = false): FieldDef =>
  ({ key, label, kind: 'check', def })
const color = (key: string, label: string, def = '#FF0000'): FieldDef =>
  ({ key, label, kind: 'color', def })

const STEPS: [string, string][] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'].map(s => [s, s])
const PLACEMENT: [string, string][] = [['above', '上方'], ['below', '下方']]
const NOTETYPE: [string, string][] = [
  ['1024th', '1024分'], ['512th', '512分'], ['256th', '256分'], ['128th', '128分'],
  ['64th', '64分'], ['32nd', '32分'], ['16th', '16分'], ['eighth', '八分'],
  ['quarter', '四分'], ['half', '二分'], ['whole', '全'], ['breve', '短'],
  ['long', '长'], ['maxima', '最长'],
]
const ARTICULATION: [string, string][] = [
  ['accent', '重音 >'], ['strong-accent', '强重音'], ['staccato', '断奏 .'],
  ['staccatissimo', '极断奏'], ['tenuto', '保持 —'], ['detached-legato', '断连'],
  ['marcato', ' marcato'], ['spiccato', '跳弓'], ['scoop', '上滑音'],
  ['plop', '下滑音'], ['doit', '上扬'], ['falloff', '下落'],
  ['stress', '重读'], ['unstress', '轻读'], ['soft-accent', '软重音'],
]
const ORNAMENT: [string, string][] = [
  ['trill-mark', '颤音 tr'], ['mordent', '下波音'], ['inverted-mordent', '上波音'],
  ['turn', '回音'], ['inverted-turn', '倒回音'], ['delayed-turn', '延迟回音'],
  ['delayed-inverted-turn', '延迟倒回音'], ['vertical-turn', '垂直回音'],
  ['inverted-vertical-turn', '倒垂直回音'], ['shake', '摇音'], ['wavy-line', '波纹线'],
  ['schleifer', '滑音'], ['tremolo', '震音'], ['haydn', '海顿装饰音'],
  ['other-ornament', '其他'], ['empty', '空'],
]
const DYNAMICS: [string, string][] = [
  ['pppppp', 'pppppp'], ['ppppp', 'ppppp'], ['pppp', 'pppp'], ['ppp', 'ppp'],
  ['pp', 'pp'], ['p', 'p'], ['mp', 'mp'], ['mf', 'mf'], ['f', 'f'], ['ff', 'ff'],
  ['fff', 'fff'], ['ffff', 'ffff'], ['fffff', 'fffff'], ['ffffff', 'ffffff'],
  ['sf', 'sf'], ['sfz', 'sfz'], ['sffz', 'sffz'], ['sfp', 'sfp'], ['sfpp', 'sfpp'],
  ['fp', 'fp'], ['rf', 'rf'], ['rfz', 'rfz'], ['fz', 'fz'], ['n', 'n'], ['pf', 'pf'],
]
const BEATUNIT: [string, string][] = [
  ['whole', '全音符'], ['half', '二分'], ['quarter', '四分'], ['eighth', '八分'],
  ['16th', '16分'], ['32nd', '32分'], ['64th', '64分'],
]
const HARMONY_KINDS: [string, string][] = [
  ['major', '大三'], ['minor', '小三'], ['augmented', '增三'], ['diminished', '减三'],
  ['dominant', '属七'], ['major-seventh', '大七'], ['minor-seventh', '小七'],
  ['diminished-seventh', '减七'], ['augmented-seventh', '增七'],
  ['half-diminished', '半减七'], ['major-minor', '大小七'], ['major-sixth', '大六'],
  ['minor-sixth', '小六'], ['dominant-ninth', '属九'], ['major-ninth', '大九'],
  ['minor-ninth', '小九'], ['dominant-11th', '属11'], ['major-11th', '大11'],
  ['minor-11th', '小11'], ['dominant-13th', '属13'], ['major-13th', '大13'],
  ['minor-13th', '小13'], ['suspended-second', '挂二'], ['suspended-fourth', '挂四'],
  ['Neapolitan', '那不勒斯'], ['Italian', '意大利'], ['French', '法国'], ['German', '德国'],
  ['pedal', '踏板'], ['power', '强力和弦'], ['Tristan', '特里斯坦'], ['other', '其他'], ['none', '无'],
]
const SYLLABIC: [string, string][] = [
  ['single', '单音节'], ['begin', '开始'], ['middle', '中间'], ['end', '结束'],
]
const COLOR_TARGETS: [string, string][] = [
  ['note', '整个音符'], ['notehead', '符头'], ['stem', '符干'], ['beam', '符尾'],
  ['accidental', '临时记号'], ['dot', '附点'], ['noteType', '时值记号'],
  ['notation', '演奏记号'], ['lyric', '歌词'], ['direction', '方向标记'],
  ['harmony', '和弦符号'], ['clef', '谱号'], ['key', '调号'], ['time', '拍号'], ['barline', '小节线'],
]
const BARSTYLE: [string, string][] = [
  ['regular', '普通'], ['dotted', '虚线'], ['dashed', '短划'], ['heavy', '粗线'],
  ['light-light', '双细'], ['light-heavy', '终止'], ['heavy-light', '粗细'],
  ['heavy-heavy', '双粗'], ['tick', '短 tick'], ['short', '短'], ['none', '无'],
]
const CLEF_SIGN: [string, string][] = [
  ['G', '高音 G'], ['F', '低音 F'], ['C', '中音 C'], ['percussion', '打击乐'], ['TAB', '六线谱'],
]
const MODE: [string, string][] = [
  ['major', '大调'], ['minor', '小调'], ['dorian', '多利亚'], ['phrygian', '弗里几亚'],
  ['lydian', '利底亚'], ['mixolydian', '混合利底亚'], ['aeolian', '爱奥利亚'],
  ['ionian', '伊奥尼亚'], ['locrian', '洛克里亚'], ['none', '无'],
]
const ENCLOSURE: [string, string][] = [
  ['none', '无'], ['square', '方括号'], ['circle', '圆'], ['oval', '椭圆'],
  ['rectangle', '矩形'], ['diamond', '菱形'], ['triangle', '三角'],
  ['pentagon', '五边形'], ['hexagon', '六边形'],
]

const n = <T>(v: unknown, fallback: T): T => (v === undefined || v === '' ? fallback : v as T)
const noteCtx = (c: OpContext) => ({
  partIndex: c.partIndex, measureIndex: c.measureIndex, noteIndex: c.noteIndex,
})
const dirCtx = (c: OpContext) => ({
  partIndex: c.partIndex, measureIndex: c.measureIndex, position: c.position,
})

// copy / paste 的剪贴板（页面会话内有效）
let noteClipboard: NoteSelection | null = null
let multiClipboard: MultiMeasureSelection | null = null

export const OP_GROUPS: OpGroup[] = [
  {
    title: '音符与音高',
    ops: [
      {
        id: 'insertNote', label: '插入音符',
        hint: '在目标位置插入；若为休止符则直接替换',
        fields: [num('duration', '时值', 4, 1), sel('noteType', '类型', NOTETYPE, 'quarter'), num('dots', '附点', 0, 0, 3)],
        needs: 'measure',
        run: (s, c, v) => insertNote(s, {
          ...noteCtx(c), voice: c.voice, staff: c.staff, position: c.position,
          pitch: c.pitch, duration: n(v.duration, 4),
          noteType: v.noteType as NoteEntry['noteType'], dots: n(v.dots, 0),
        }),
      },
      {
        id: 'removeNote', label: '删除音符', hint: '删除后以等长休止符占位',
        fields: [], needs: 'note',
        run: (s, c) => removeNote(s, noteCtx(c)),
      },
      {
        id: 'addChord', label: '加入和弦音', hint: '给目标音符追加一个同位置音',
        fields: [], needs: 'note',
        run: (s, c) => addChord(s, { ...noteCtx(c), pitch: c.pitch }),
      },
      {
        id: 'setNotePitch', label: '设置音高', hint: '用上方音高栏的音级/升降号/八度',
        fields: [], needs: 'note',
        run: (s, c) => setNotePitch(s, { ...noteCtx(c), pitch: c.pitch }),
      },
      {
        id: 'setNotePitchBySemitone', label: '按半音值设置音高', hint: 'C4=60，自动按调号选择等音拼写',
        fields: [num('semitone', '半音值', 60, 0, 127), chk('preferSharp', '倾向升号')], needs: 'note',
        run: (s, c, v) => setNotePitchBySemitone(s, {
          ...noteCtx(c), semitone: n(v.semitone, 60), preferSharp: Boolean(v.preferSharp),
        }),
      },
      {
        id: 'shiftNotePitch', label: '移高/移低音符', hint: '正数升高、负数降低',
        fields: [num('semitones', '半音数', 1, -24, 24), chk('preferSharp', '倾向升号')], needs: 'note',
        run: (s, c, v) => shiftNotePitch(s, {
          ...noteCtx(c), semitones: n(v.semitones, 1), preferSharp: Boolean(v.preferSharp),
        }),
      },
      {
        id: 'raiseAccidental', label: '升高临时记号', hint: 'C→C♯，C♯→C𝄪，最多 +2',
        fields: [], needs: 'note',
        run: (s, c) => raiseAccidental(s, noteCtx(c)),
      },
      {
        id: 'lowerAccidental', label: '降低临时记号', hint: 'C♯→C，C→C♭，最多 -2',
        fields: [], needs: 'note',
        run: (s, c) => lowerAccidental(s, noteCtx(c)),
      },
      {
        id: 'changeNoteDuration', label: '修改音符时值', hint: '变长会占用后续休止符，变短会补休止符',
        fields: [num('newDuration', '新时值', 4, 1), sel('noteType', '类型', NOTETYPE, 'quarter'), num('dots', '附点', 0, 0, 3)],
        needs: 'note',
        run: (s, c, v) => changeNoteDuration(s, {
          ...noteCtx(c), newDuration: n(v.newDuration, 4),
          noteType: v.noteType as NoteEntry['noteType'], dots: n(v.dots, 0),
        }),
      },
      {
        id: 'transpose', label: '全曲移调', hint: '正数升高、负数降低，作用于所有声部',
        fields: [num('semitones', '半音数', 2, -24, 24)],
        run: (s, _c, v) => transpose(s, n(v.semitones, 2)),
      },
      {
        id: 'addGraceNote', label: '添加装饰音', hint: '在目标音符前插入一个无时值的装饰音',
        fields: [sel('noteType', '类型', NOTETYPE, 'eighth'), chk('slash', '带斜线')], needs: 'note',
        run: (s, c, v) => addGraceNote(s, {
          ...noteCtx(c), targetNoteIndex: c.noteIndex, pitch: c.pitch,
          noteType: v.noteType as 'eighth', slash: Boolean(v.slash), voice: c.voice, staff: c.staff,
        }),
      },
      {
        id: 'removeGraceNote', label: '删除装饰音', hint: '按小节内装饰音序号删除',
        fields: [num('graceNoteIndex', '序号', 0, 0)], needs: 'measure',
        run: (s, c, v) => removeGraceNote(s, { ...noteCtx(c), graceNoteIndex: n(v.graceNoteIndex, 0) }),
      },
      {
        id: 'convertToGrace', label: '将音符转为装饰音', hint: '该音符的时值会被移除',
        fields: [chk('slash', '带斜线')], needs: 'note',
        run: (s, c, v) => convertToGrace(s, { ...noteCtx(c), slash: Boolean(v.slash) }),
      },
      {
        id: 'moveNoteToStaff', label: '移动音符到其他谱表', hint: '用于大谱表/多谱表声部',
        fields: [num('targetStaff', '目标谱表', 1, 1, 8)], needs: 'note',
        run: (s, c, v) => moveNoteToStaff(s, { ...noteCtx(c), targetStaff: n(v.targetStaff, 1) }),
      },
    ],
  },
  {
    title: '调号 · 拍号 · 谱号 · 结构',
    ops: [
      {
        id: 'changeKey', label: '改变调号', hint: '从指定小节（按小节编号）起生效，作用于所有声部',
        fields: [num('fifths', '升降号数', 0, -7, 7), sel('mode', '调式', MODE, 'major'), txt('fromMeasure', '起始小节编号', '1')],
        run: (s, c, v) => changeKey(s, {
          fifths: n(v.fifths, 0), mode: v.mode as 'major',
        }, { fromMeasure: n(v.fromMeasure, c.measureNumber) }),
      },
      {
        id: 'changeTime', label: '改变拍号', hint: '从指定小节起生效，作用于所有声部',
        fields: [num('beats', '分子', 4, 1, 32), num('beatType', '分母', 4, 1, 32), txt('fromMeasure', '起始小节编号', '1')],
        run: (s, c, v) => changeTime(s, {
          beats: String(n(v.beats, 4)), beatType: n(v.beatType, 4),
        }, { fromMeasure: n(v.fromMeasure, c.measureNumber) }),
      },
      {
        id: 'insertClefChange', label: '插入谱号变换', hint: '在小节内指定位置插入新谱号',
        fields: [sel('sign', '谱号', CLEF_SIGN, 'G'), num('line', '线号', 2, 1, 5)], needs: 'measure',
        run: (s, c, v) => insertClefChange(s, {
          partIndex: c.partIndex, measureIndex: c.measureIndex, position: c.position,
          clef: { sign: v.sign as 'G', line: n(v.line, 2) },
        }),
      },
      {
        id: 'insertMeasure', label: '插入小节', hint: '在指定小节编号之后插入，作用于所有声部',
        fields: [txt('afterMeasure', '在第几小节后', '1'), chk('copyAttributes', '复制调号拍号谱号')],
        run: (s, c, v) => insertMeasure(s, {
          afterMeasure: n(v.afterMeasure, c.measureNumber), copyAttributes: Boolean(v.copyAttributes),
        }),
      },
      {
        id: 'deleteMeasure', label: '删除小节', hint: '按小节编号删除，作用于所有声部（不可撤销）',
        fields: [txt('measureNumber', '小节编号', '1')],
        run: (s, c, v) => deleteMeasure(s, n(v.measureNumber, c.measureNumber)),
      },
      {
        id: 'addVoice', label: '添加声部层', hint: '在目标小节添加一个填满休止符的声部',
        fields: [txt('voice', '声部号', '2'), num('staff', '谱表', 1, 1, 8)], needs: 'measure',
        run: (s, c, v) => addVoice(s, {
          partIndex: c.partIndex, measureIndex: c.measureIndex,
          voice: n(v.voice, '2'), staff: n(v.staff, 1),
        }),
      },
      {
        id: 'addPart', label: '添加乐器声部', hint: '在谱末追加一个新声部',
        fields: [txt('id', '声部 ID', 'PNew'), txt('name', '名称', 'New Instrument'), txt('abbreviation', '缩写', 'New')],
        run: (s, _c, v) => addPart(s, {
          id: n(v.id, 'PNew'), name: n(v.name, 'New Instrument'), abbreviation: n(v.abbreviation, 'New'),
        }),
      },
      {
        id: 'removePart', label: '删除乐器声部', hint: '按声部 ID 删除（不可撤销）',
        fields: [txt('partId', '声部 ID', 'P1')], needs: 'part',
        run: (s, c, v) => removePart(s, n(v.partId, c.partId)),
      },
      {
        id: 'duplicatePart', label: '复制乐器声部', hint: '完整复制一个声部的所有小节',
        fields: [txt('sourcePartId', '源声部 ID', 'P1'), txt('newPartId', '新声部 ID', 'P2'), txt('newPartName', '新名称', 'Copy')],
        run: (s, _c, v) => duplicatePart(s, {
          sourcePartId: n(v.sourcePartId, 'P1'), newPartId: n(v.newPartId, 'P2'),
          newPartName: n(v.newPartName, 'Copy'),
        }),
      },
      {
        id: 'setStaves', label: '设置谱表数量', hint: '用于钢琴大谱表等多谱表声部',
        fields: [num('staves', '谱表数', 2, 1, 8), num('fromMeasure', '起始小节 index', 0, 0)], needs: 'part',
        run: (s, c, v) => setStaves(s, {
          partIndex: c.partIndex, staves: n(v.staves, 2), fromMeasure: n(v.fromMeasure, 0),
        }),
      },
    ],
  },
  {
    title: '连音线 · 演奏法 · 装饰',
    ops: [
      {
        id: 'addTie', label: '添加连音线', hint: '连接两个同音高的音符',
        fields: [num('endMeasureIndex', '结束小节 index', 0, 0), num('endNoteIndex', '结束音符序号', 0, 0)], needs: 'note',
        run: (s, c, v) => addTie(s, {
          partIndex: c.partIndex, startMeasureIndex: c.measureIndex, startNoteIndex: c.noteIndex,
          endMeasureIndex: n(v.endMeasureIndex, 0), endNoteIndex: n(v.endNoteIndex, 0),
        }),
      },
      {
        id: 'removeTie', label: '移除连音线', fields: [], needs: 'note',
        run: (s, c) => removeTie(s, noteCtx(c)),
      },
      {
        id: 'addSlur', label: '添加连线', hint: '连接任意两个音符',
        fields: [num('endMeasureIndex', '结束小节 index', 0, 0), num('endNoteIndex', '结束音符序号', 0, 0), num('number', '编号', 1, 1), sel('placement', '位置', PLACEMENT)],
        needs: 'note',
        run: (s, c, v) => addSlur(s, {
          partIndex: c.partIndex, startMeasureIndex: c.measureIndex, startNoteIndex: c.noteIndex,
          endMeasureIndex: n(v.endMeasureIndex, 0), endNoteIndex: n(v.endNoteIndex, 0),
          number: n(v.number, 1), placement: v.placement as 'above',
        }),
      },
      {
        id: 'removeSlur', label: '移除连线', fields: [num('number', '编号', 1, 1)], needs: 'note',
        run: (s, c, v) => removeSlur(s, { ...noteCtx(c), number: n(v.number, 1) }),
      },
      {
        id: 'addArticulation', label: '添加演奏法', hint: '断奏、重音、保持音等',
        fields: [sel('articulation', '类型', ARTICULATION, 'staccato'), sel('placement', '位置', PLACEMENT)],
        needs: 'note',
        run: (s, c, v) => addArticulation(s, {
          ...noteCtx(c), articulation: v.articulation as 'staccato', placement: v.placement as 'above',
        }),
      },
      {
        id: 'removeArticulation', label: '移除演奏法',
        fields: [sel('articulation', '类型', ARTICULATION, 'staccato')], needs: 'note',
        run: (s, c, v) => removeArticulation(s, { ...noteCtx(c), articulation: v.articulation as 'staccato' }),
      },
      {
        id: 'addFermata', label: '添加延长记号',
        fields: [
          sel('shape', '形状', [['normal', '普通'], ['angled', '角形'], ['square', '方形'], ['double-angled', '双角'], ['double-square', '双方'], ['double-dot', '双点'], ['half-curve', '半弧'], ['curlew', '鹬形']]),
          sel('fermataType', '朝向', [['upright', '正立'], ['inverted', '倒立']]),
          sel('placement', '位置', PLACEMENT),
        ],
        needs: 'note',
        run: (s, c, v) => addFermata(s, {
          ...noteCtx(c), shape: v.shape as 'normal', fermataType: v.fermataType as 'upright',
          placement: v.placement as 'above',
        }),
      },
      {
        id: 'removeFermata', label: '移除延长记号', fields: [], needs: 'note',
        run: (s, c) => removeFermata(s, noteCtx(c)),
      },
      {
        id: 'addBreathMark', label: '添加换气记号',
        fields: [sel('breathMarkType', '类型', [['comma', '逗号'], ['tick', '勾'], ['upbow', '上弓'], ['salzedo', '萨尔泽多']]), sel('placement', '位置', PLACEMENT)],
        needs: 'note',
        run: (s, c, v) => addBreathMark(s, {
          ...noteCtx(c), breathMarkType: v.breathMarkType as 'comma', placement: v.placement as 'above',
        }),
      },
      {
        id: 'removeBreathMark', label: '移除换气记号', fields: [], needs: 'note',
        run: (s, c) => removeBreathMark(s, noteCtx(c)),
      },
      {
        id: 'addCaesura', label: '添加休止记号',
        fields: [sel('caesuraType', '类型', [['normal', '普通'], ['thick', '粗'], ['short', '短'], ['curved', '弧形'], ['single', '单线']]), sel('placement', '位置', PLACEMENT)],
        needs: 'note',
        run: (s, c, v) => addCaesura(s, {
          ...noteCtx(c), caesuraType: v.caesuraType as 'normal', placement: v.placement as 'above',
        }),
      },
      {
        id: 'removeCaesura', label: '移除休止记号', fields: [], needs: 'note',
        run: (s, c) => removeCaesura(s, noteCtx(c)),
      },
      {
        id: 'addOrnament', label: '添加装饰音记号',
        fields: [sel('ornament', '类型', ORNAMENT, 'trill-mark'), sel('placement', '位置', PLACEMENT)],
        needs: 'note',
        run: (s, c, v) => addOrnament(s, {
          ...noteCtx(c), ornament: v.ornament as 'trill-mark', placement: v.placement as 'above',
        }),
      },
      {
        id: 'removeOrnament', label: '移除装饰音记号',
        fields: [sel('ornament', '类型', ORNAMENT, 'trill-mark')], needs: 'note',
        run: (s, c, v) => removeOrnament(s, { ...noteCtx(c), ornament: v.ornament as 'trill-mark' }),
      },
      {
        id: 'addFingering', label: '添加指法',
        fields: [txt('fingering', '指法', '1'), chk('substitution', '换指'), chk('alternate', '替代'), sel('placement', '位置', PLACEMENT)],
        needs: 'note',
        run: (s, c, v) => addFingering(s, {
          ...noteCtx(c), fingering: n(v.fingering, '1'), substitution: Boolean(v.substitution),
          alternate: Boolean(v.alternate), placement: v.placement as 'above',
        }),
      },
      {
        id: 'removeFingering', label: '移除指法', fields: [], needs: 'note',
        run: (s, c) => removeFingering(s, noteCtx(c)),
      },
      {
        id: 'addBowing', label: '添加弓法',
        fields: [sel('bowingType', '方向', [['up-bow', '上弓'], ['down-bow', '下弓']]), sel('placement', '位置', PLACEMENT)],
        needs: 'note',
        run: (s, c, v) => addBowing(s, {
          ...noteCtx(c), bowingType: v.bowingType as 'up-bow', placement: v.placement as 'above',
        }),
      },
      {
        id: 'removeBowing', label: '移除弓法',
        fields: [sel('bowingType', '方向', [['up-bow', '上弓'], ['down-bow', '下弓']])], needs: 'note',
        run: (s, c, v) => removeBowing(s, { ...noteCtx(c), bowingType: v.bowingType as 'up-bow' }),
      },
      {
        id: 'addStringNumber', label: '添加弦号',
        fields: [num('stringNumber', '弦号', 1, 1, 12), sel('placement', '位置', PLACEMENT)], needs: 'note',
        run: (s, c, v) => addStringNumber(s, {
          ...noteCtx(c), stringNumber: n(v.stringNumber, 1), placement: v.placement as 'above',
        }),
      },
      {
        id: 'removeStringNumber', label: '移除弦号', fields: [], needs: 'note',
        run: (s, c) => removeStringNumber(s, noteCtx(c)),
      },
      {
        id: 'addOctaveShift', label: '添加八度移位 (8va/8vb)',
        fields: [sel('shiftType', '方向', [['down', '高八度记谱 (8va)'], ['up', '低八度记谱 (8vb)']]), num('size', '倍数', 1, 1, 3)],
        needs: 'measure',
        run: (s, c, v) => addOctaveShift(s, {
          ...dirCtx(c), shiftType: v.shiftType as 'down', size: n(v.size, 1),
        }),
      },
      {
        id: 'stopOctaveShift', label: '结束八度移位', fields: [num('size', '倍数', 1, 1, 3)], needs: 'measure',
        run: (s, c, v) => stopOctaveShift(s, { ...dirCtx(c), size: n(v.size, 1) }),
      },
      {
        id: 'removeOctaveShift', label: '移除八度移位', fields: [num('index', '序号', 0, 0)], needs: 'measure',
        run: (s, c, v) => removeOctaveShift(s, { ...dirCtx(c), octaveShiftIndex: n(v.index, 0) }),
      },
    ],
  },
  {
    title: '力度 · 速度 · 踏板',
    ops: [
      {
        id: 'addDynamics', label: '添加力度记号', hint: '在当前位置插入 f / p 等',
        fields: [sel('dynamics', '力度', DYNAMICS, 'f'), sel('placement', '位置', PLACEMENT)], needs: 'measure',
        run: (s, c, v) => addDynamics(s, {
          ...dirCtx(c), dynamics: v.dynamics as 'f', placement: v.placement as 'above',
        }),
      },
      {
        id: 'modifyDynamics', label: '修改力度记号',
        fields: [num('directionIndex', '序号', 0, 0), sel('dynamics', '新力度', DYNAMICS, 'f'), sel('placement', '位置', PLACEMENT)],
        needs: 'measure',
        run: (s, c, v) => modifyDynamics(s, {
          partIndex: c.partIndex, measureIndex: c.measureIndex,
          directionIndex: n(v.directionIndex, 0), dynamics: v.dynamics as 'f', placement: v.placement as 'above',
        }),
      },
      {
        id: 'removeDynamics', label: '移除力度记号', fields: [num('directionIndex', '序号', 0, 0)], needs: 'measure',
        run: (s, c, v) => removeDynamics(s, {
          partIndex: c.partIndex, measureIndex: c.measureIndex, directionIndex: n(v.directionIndex, 0),
        }),
      },
      {
        id: 'addTempo', label: '添加速度记号',
        fields: [num('bpm', 'BPM', 120, 1, 400), sel('beatUnit', '拍单位', BEATUNIT, 'quarter'), txt('text', '文字（如 Allegro）', ''), sel('placement', '位置', PLACEMENT)],
        needs: 'measure',
        run: (s, c, v) => addTempo(s, {
          ...dirCtx(c), bpm: n(v.bpm, 120), beatUnit: v.beatUnit as 'quarter',
          text: n(v.text, ''), placement: v.placement as 'above',
        }),
      },
      {
        id: 'modifyTempo', label: '修改速度记号',
        fields: [num('directionIndex', '序号', 0, 0), num('bpm', '新 BPM', 120, 1, 400), txt('text', '文字', '')],
        needs: 'measure',
        run: (s, c, v) => modifyTempo(s, {
          partIndex: c.partIndex, measureIndex: c.measureIndex,
          directionIndex: n(v.directionIndex, 0), bpm: n(v.bpm, 120), text: n(v.text, ''),
        }),
      },
      {
        id: 'removeTempo', label: '移除速度记号', fields: [num('directionIndex', '序号', 0, 0)], needs: 'measure',
        run: (s, c, v) => removeTempo(s, {
          partIndex: c.partIndex, measureIndex: c.measureIndex, directionIndex: n(v.directionIndex, 0),
        }),
      },
      {
        id: 'addWedge', label: '添加渐强/渐弱', hint: '跨小节的范围记号',
        fields: [
          sel('type', '类型', [['crescendo', '渐强 <'], ['diminuendo', '渐弱 >']]),
          num('startMeasure', '起始小节 index', 0, 0), num('startPosition', '起始位置', 0, 0),
          num('endMeasure', '结束小节 index', 0, 0), num('endPosition', '结束位置', 4, 0),
          sel('placement', '位置', PLACEMENT),
        ],
        needs: 'measure',
        run: (s, c, v) => addWedge(s, {
          partIndex: c.partIndex, startMeasureIndex: n(v.startMeasure, c.measureIndex),
          startPosition: n(v.startPosition, 0), endMeasureIndex: n(v.endMeasure, c.measureIndex),
          endPosition: n(v.endPosition, 4), type: v.type as 'crescendo', placement: v.placement as 'above',
        }),
      },
      {
        id: 'removeWedge', label: '移除渐强/渐弱', fields: [num('directionIndex', '序号', 0, 0)], needs: 'measure',
        run: (s, c, v) => removeWedge(s, {
          partIndex: c.partIndex, measureIndex: c.measureIndex, directionIndex: n(v.directionIndex, 0),
        }),
      },
      {
        id: 'addPedal', label: '添加踏板记号',
        fields: [
          sel('pedalType', '类型', [
            ['start', '踩下'], ['stop', '抬起'], ['change', '更换'], ['continue', '保持'],
            ['sostenuto', '持音'], ['discontinue', '中止'], ['resume', '恢复'],
          ]),
          chk('line', '用连线显示'), sel('placement', '位置', PLACEMENT),
        ],
        needs: 'measure',
        run: (s, c, v) => addPedal(s, {
          ...dirCtx(c), pedalType: v.pedalType as 'start', line: Boolean(v.line), placement: v.placement as 'above',
        }),
      },
      {
        id: 'removePedal', label: '移除踏板记号', fields: [num('directionIndex', '序号', 0, 0)], needs: 'measure',
        run: (s, c, v) => removePedal(s, {
          partIndex: c.partIndex, measureIndex: c.measureIndex, directionIndex: n(v.directionIndex, 0),
        }),
      },
    ],
  },
  {
    title: '歌词 · 和弦符号 · 文字',
    ops: [
      {
        id: 'addLyric', label: '添加歌词', fields: [txt('text', '歌词', ''), sel('syllabic', '音节', SYLLABIC, 'single'), num('verse', '段数', 1, 1)], needs: 'note',
        run: (s, c, v) => addLyric(s, {
          ...noteCtx(c), text: n(v.text, ''), syllabic: v.syllabic as 'single', verse: n(v.verse, 1),
        }),
      },
      {
        id: 'updateLyric', label: '修改歌词', fields: [num('verse', '段数', 1, 1), txt('text', '新歌词', ''), sel('syllabic', '音节', SYLLABIC, 'single')], needs: 'note',
        run: (s, c, v) => updateLyric(s, {
          ...noteCtx(c), verse: n(v.verse, 1), text: n(v.text, ''), syllabic: v.syllabic as 'single',
        }),
      },
      {
        id: 'removeLyric', label: '移除歌词', fields: [num('verse', '段数', 1, 1)], needs: 'note',
        run: (s, c, v) => removeLyric(s, { ...noteCtx(c), verse: n(v.verse, 1) }),
      },
      {
        id: 'addHarmony', label: '添加和弦符号',
        fields: [
          sel('rootStep', '根音', STEPS, 'C'), num('rootAlter', '根音升降', 0, -2, 2),
          sel('kind', '和弦类型', HARMONY_KINDS, 'major'), txt('kindText', '类型文字', ''),
        ],
        needs: 'measure',
        run: (s, c, v) => addHarmony(s, {
          ...dirCtx(c), root: { step: n(v.rootStep, 'C'), alter: n(v.rootAlter, 0) },
          kind: v.kind as HarmonyKind, kindText: n(v.kindText, ''),
        }),
      },
      {
        id: 'updateHarmony', label: '修改和弦符号',
        fields: [
          num('harmonyIndex', '序号', 0, 0), sel('rootStep', '根音', STEPS, 'C'),
          num('rootAlter', '根音升降', 0, -2, 2), sel('kind', '和弦类型', HARMONY_KINDS, 'major'),
        ],
        needs: 'measure',
        run: (s, c, v) => updateHarmony(s, {
          partIndex: c.partIndex, measureIndex: c.measureIndex, harmonyIndex: n(v.harmonyIndex, 0),
          root: { step: n(v.rootStep, 'C'), alter: n(v.rootAlter, 0) }, kind: v.kind as HarmonyKind,
        }),
      },
      {
        id: 'removeHarmony', label: '移除和弦符号', fields: [num('harmonyIndex', '序号', 0, 0)], needs: 'measure',
        run: (s, c, v) => removeHarmony(s, {
          partIndex: c.partIndex, measureIndex: c.measureIndex, harmonyIndex: n(v.harmonyIndex, 0),
        }),
      },
      {
        id: 'addText', label: '添加文字标记', hint: '表情术语、演奏提示等',
        fields: [txt('text', '文字', ''), sel('fontStyle', '字形', [['normal', '常规'], ['italic', '斜体']]), sel('fontWeight', '字重', [['normal', '常规'], ['bold', '粗体']]), sel('placement', '位置', PLACEMENT)],
        needs: 'measure',
        run: (s, c, v) => addText(s, {
          ...dirCtx(c), text: n(v.text, ''), fontStyle: v.fontStyle as 'normal',
          fontWeight: v.fontWeight as 'normal', placement: v.placement as 'above',
        }),
      },
      {
        id: 'addRehearsalMark', label: '添加排练号',
        fields: [txt('text', '文字（A / B / 1…）', 'A'), sel('enclosure', '外框', ENCLOSURE, 'none')],
        needs: 'measure',
        run: (s, c, v) => addRehearsalMark(s, {
          partIndex: c.partIndex, measureIndex: c.measureIndex,
          text: n(v.text, 'A'), enclosure: v.enclosure as 'none',
        }),
      },
      {
        id: 'addSegno', label: '添加 Segno 记号', fields: [], needs: 'measure',
        run: (s, c) => addSegno(s, dirCtx(c)),
      },
      {
        id: 'addCoda', label: '添加 Coda 记号', fields: [], needs: 'measure',
        run: (s, c) => addCoda(s, dirCtx(c)),
      },
      {
        id: 'addDaCapo', label: '添加 D.C. 记号', fields: [], needs: 'measure',
        run: (s, c) => addDaCapo(s, dirCtx(c)),
      },
      {
        id: 'addDalSegno', label: '添加 D.S. 记号', fields: [], needs: 'measure',
        run: (s, c) => addDalSegno(s, dirCtx(c)),
      },
      {
        id: 'addFine', label: '添加 Fine 记号', fields: [], needs: 'measure',
        run: (s, c) => addFine(s, dirCtx(c)),
      },
      {
        id: 'addToCoda', label: '添加 To Coda 记号', fields: [], needs: 'measure',
        run: (s, c) => addToCoda(s, dirCtx(c)),
      },
    ],
  },
  {
    title: '小节线 · 反复 · 结尾',
    ops: [
      {
        id: 'changeBarline', label: '设置小节线样式',
        fields: [sel('location', '位置', [['right', '右'], ['left', '左'], ['middle', '中']]), sel('barStyle', '样式', BARSTYLE, 'regular')],
        needs: 'measure',
        run: (s, c, v) => changeBarline(s, {
          partIndex: c.partIndex, measureIndex: c.measureIndex,
          location: v.location as 'right', barStyle: v.barStyle as 'regular',
        }),
      },
      {
        id: 'addRepeatBarline', label: '添加反复记号',
        fields: [sel('direction', '方向', [['forward', '开始反复'], ['backward', '结束反复']]), num('times', '次数', 2, 1, 16)],
        needs: 'measure',
        run: (s, c, v) => addRepeatBarline(s, {
          partIndex: c.partIndex, measureIndex: c.measureIndex,
          direction: v.direction as 'forward', times: n(v.times, 2),
        }),
      },
      {
        id: 'removeRepeatBarline', label: '移除反复记号',
        fields: [sel('location', '位置', [['left', '左'], ['right', '右']])], needs: 'measure',
        run: (s, c, v) => removeRepeatBarline(s, {
          partIndex: c.partIndex, measureIndex: c.measureIndex, location: v.location as 'left',
        }),
      },
      {
        id: 'addEnding', label: '添加结尾括号 (1./2.)',
        fields: [txt('number', '编号', '1'), sel('type', '类型', [['start', '开始'], ['stop', '结束'], ['discontinue', '中断']])],
        needs: 'measure',
        run: (s, c, v) => addEnding(s, {
          partIndex: c.partIndex, measureIndex: c.measureIndex,
          number: n(v.number, '1'), type: v.type as 'start',
        }),
      },
      {
        id: 'removeEnding', label: '移除结尾括号',
        fields: [sel('location', '位置', [['left', '左'], ['right', '右']])], needs: 'measure',
        run: (s, c, v) => removeEnding(s, {
          partIndex: c.partIndex, measureIndex: c.measureIndex, location: v.location as 'left',
        }),
      },
    ],
  },
  {
    title: '符尾分组 · 连音 · 颜色',
    ops: [
      {
        id: 'autoBeam', label: '自动符尾分组', hint: '按拍号把八分音符及以下自动分组',
        fields: [txt('voice', '声部号（留空=全部）', ''), chk('groupByBeat', '按拍分组', true)],
        needs: 'measure',
        run: (s, c, v) => autoBeam(s, {
          partIndex: c.partIndex, measureIndex: c.measureIndex,
          voice: n(v.voice, '') || undefined, groupByBeat: Boolean(v.groupByBeat),
        }),
      },
      {
        id: 'addBeam', label: '手动添加符尾',
        fields: [num('startNoteIndex', '起始音符序号', 0, 0), num('noteCount', '音符数', 2, 2), num('beamLevel', '层级', 1, 1, 4)],
        needs: 'measure',
        run: (s, c, v) => addBeam(s, {
          partIndex: c.partIndex, measureIndex: c.measureIndex,
          startNoteIndex: n(v.startNoteIndex, 0), noteCount: n(v.noteCount, 2), beamLevel: n(v.beamLevel, 1),
        }),
      },
      {
        id: 'removeBeam', label: '移除符尾',
        fields: [num('noteIndex', '音符序号', 0, 0), num('beamLevel', '层级（0=全部）', 0, 0, 4)],
        needs: 'measure',
        run: (s, c, v) => removeBeam(s, {
          partIndex: c.partIndex, measureIndex: c.measureIndex,
          noteIndex: n(v.noteIndex, 0), beamLevel: n(v.beamLevel, 0) || undefined,
        }),
      },
      {
        id: 'createTuplet', label: '创建连音符', hint: '如 3 个八分音符占 2 个的时间 = 三连音',
        fields: [
          num('startNoteIndex', '起始音符序号', 0, 0), num('noteCount', '音符数', 3, 2),
          num('actualNotes', '实际音数', 3, 2), num('normalNotes', '正常音数', 2, 1),
          chk('bracket', '显示括号', true),
          sel('showNumber', '显示数字', [['actual', '实际数'], ['both', '两者'], ['none', '不显示']]),
        ],
        needs: 'measure',
        run: (s, c, v) => createTuplet(s, {
          partIndex: c.partIndex, measureIndex: c.measureIndex,
          startNoteIndex: n(v.startNoteIndex, 0), noteCount: n(v.noteCount, 3),
          actualNotes: n(v.actualNotes, 3), normalNotes: n(v.normalNotes, 2),
          bracket: Boolean(v.bracket), showNumber: v.showNumber as 'actual',
        }),
      },
      {
        id: 'removeTuplet', label: '移除连音符', fields: [], needs: 'note',
        run: (s, c) => removeTuplet(s, noteCtx(c)),
      },
      {
        id: 'setColor', label: '设置元素颜色', hint: '仅影响显示，不影响 MIDI 导出',
        fields: [color('color', '颜色', '#FF0000'), sel('target', '目标', COLOR_TARGETS, 'note')],
        run: (s, c, v) => setColor(s, {
          color: n(v.color, '#FF0000'), targets: [v.target as 'note'],
          partIndices: [c.partIndex], measureNumbers: [c.measureNumber],
        }),
      },
      {
        id: 'clearColors', label: '清除全部颜色', hint: '移除整份乐谱中所有颜色',
        fields: [],
        run: (s) => clearColors(s),
      },
    ],
  },
  {
    title: '复制 · 粘贴 · 剪切',
    ops: [
      {
        id: 'copyNotes', label: '复制音符', hint: '保存到页面剪贴板，供粘贴使用',
        fields: [num('startPosition', '起始位置', 0, 0), num('endPosition', '结束位置', 4, 1), txt('voice', '声部号', '1')],
        needs: 'measure',
        run: (s, c, v) => {
          const res = copyNotes(s, {
            partIndex: c.partIndex, measureIndex: c.measureIndex,
            startPosition: n(v.startPosition, 0), endPosition: n(v.endPosition, 4), voice: n(v.voice, '1'),
          })
          if (!res.success) return { __opError: res.errors.map(e => e.message).join('；') }
          noteClipboard = res.data
          return s
        },
      },
      {
        id: 'cutNotes', label: '剪切音符', hint: '复制到剪贴板并从原位置移除',
        fields: [num('startPosition', '起始位置', 0, 0), num('endPosition', '结束位置', 4, 1), txt('voice', '声部号', '1')],
        needs: 'measure',
        run: (s, c, v) => {
          const res = cutNotes(s, {
            partIndex: c.partIndex, measureIndex: c.measureIndex,
            startPosition: n(v.startPosition, 0), endPosition: n(v.endPosition, 4), voice: n(v.voice, '1'),
          })
          if (!res.success) return { __opError: res.errors.map(e => e.message).join('；') }
          noteClipboard = res.data.selection
          return res.data.score
        },
      },
      {
        id: 'pasteNotes', label: '粘贴音符', hint: '需先复制或剪切',
        fields: [num('position', '目标位置', 0, 0), txt('voice', '声部号（留空=原声部）', ''), chk('overwrite', '覆盖已有音符', true)],
        needs: 'measure',
        run: (s, c, v) => {
          if (!noteClipboard) return { __opError: '剪贴板为空，请先执行复制或剪切' }
          return pasteNotes(s, {
            selection: noteClipboard, partIndex: c.partIndex, measureIndex: c.measureIndex,
            position: n(v.position, c.position), voice: n(v.voice, '') || undefined,
            overwrite: Boolean(v.overwrite),
          })
        },
      },
      {
        id: 'copyNotesMultiMeasure', label: '复制多小节', hint: '跨小节复制到一个剪贴板',
        fields: [num('startMeasureIndex', '起始小节 index', 0, 0), num('endMeasureIndex', '结束小节 index', 0, 0), txt('voice', '声部号', '1')],
        needs: 'part',
        run: (s, c, v) => {
          const res = copyNotesMultiMeasure(s, {
            partIndex: c.partIndex, startMeasureIndex: n(v.startMeasureIndex, c.measureIndex),
            endMeasureIndex: n(v.endMeasureIndex, c.measureIndex), voice: n(v.voice, '1'),
          })
          if (!res.success) return { __opError: res.errors.map(e => e.message).join('；') }
          multiClipboard = res.data
          return s
        },
      },
      {
        id: 'pasteNotesMultiMeasure', label: '粘贴多小节', hint: '需先复制多小节',
        fields: [num('startMeasureIndex', '目标小节 index', 0, 0), txt('voice', '声部号（留空=原声部）', ''), chk('overwrite', '覆盖已有音符', true)],
        needs: 'part',
        run: (s, c, v) => {
          if (!multiClipboard) return { __opError: '剪贴板为空，请先复制多小节' }
          return pasteNotesMultiMeasure(s, {
            selection: multiClipboard, partIndex: c.partIndex,
            startMeasureIndex: n(v.startMeasureIndex, c.measureIndex),
            voice: n(v.voice, '') || undefined, overwrite: Boolean(v.overwrite),
          })
        },
      },
    ],
  },
]

export function normalizeResult(res: OpResult): { score: Score | null; error?: string } {
  if ('__opError' in res) return { score: null, error: res.__opError }
  if ('success' in res) {
    if (res.success) return { score: res.data }
    return { score: null, error: res.errors.map(e => e.message).join('；') || '操作失败' }
  }
  return { score: res }
}
