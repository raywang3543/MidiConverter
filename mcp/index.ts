// MidiConverter 的 MCP 工具定义。只做工具注册与参数校验，具体逻辑在 core.ts。
import { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import {
  CONVERT_TARGETS,
  applyOperation,
  convertScore,
  createEditorLink,
  getExample,
  listOperations,
  loadScore,
  scoreInfo,
  serializeScore,
  validateScore,
} from './core'

const INSTRUCTIONS = `Tools for MidiConverter, a local MusicXML / ABC editor and MIDI converter.
Typical flow: pass a score as text (MusicXML or ABC), a local path, or base64. Check it with validate_score, inspect it with score_info, call list_operations to discover edit operations, apply them with apply_operation, then convert_score to get MIDI / MusicXML / ABC bytes, or create_editor_link to open the score in the MidiConverter web editor. All work happens locally; create_editor_link carries the score inside the URL fragment and uploads nothing.`

const scoreSource = z.object({
  score: z.string().optional().describe('MusicXML 或 ABC 乐谱文本（与 path / base64 三选一）'),
  path: z.string().optional().describe('本地乐谱文件路径，支持 .xml / .mxl / .abc（与 score / base64 三选一）'),
  base64: z.string().optional().describe('乐谱文件内容的 base64，适合二进制 .mxl（与 score / path 三选一）'),
})

const contextInput = z.object({
  partIndex: z.number().int().min(0).optional().describe('声部下标，默认 0'),
  measureIndex: z.number().int().min(0).optional().describe('小节下标，默认 0'),
  noteIndex: z.number().int().optional().describe('小节内音符序号（非休止符，从 0 开始），默认取第一个；-1 表示无'),
  voice: z.string().optional().describe('声部号，默认取所选音符或 1'),
  staff: z.number().int().optional().describe('谱表号，默认取所选音符或 1'),
  position: z.number().optional().describe('小节内位置（divisions），无选中音符时使用'),
  pitch: z.object({
    step: z.enum(['A', 'B', 'C', 'D', 'E', 'F', 'G']),
    alter: z.number().int().optional(),
    octave: z.number().int().optional(),
  }).optional().describe('音高，默认取所选音符；设置音高类操作会把音符改为它'),
})

const text = (value: unknown) => ({
  content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
})

const failure = (error: unknown) => ({
  content: [{ type: 'text' as const, text: error instanceof Error ? error.message : String(error) }],
  isError: true,
})

export function createMcpServer(): McpServer {
  const server = new McpServer(
    { name: 'midiconverter', title: 'MidiConverter', version: '1.0.0' },
    { instructions: INSTRUCTIONS },
  )
  const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const

  server.registerTool(
    'validate_score',
    {
      title: 'Validate a score',
      description: 'Parse and validate a MusicXML / ABC score. Returns validity, whether MIDI export is allowed, part / measure / note counts, and all errors, warnings and infos.',
      inputSchema: scoreSource,
      annotations: { ...readOnly, title: 'Validate a score' },
    },
    async (input) => {
      try {
        return text(validateScore(await loadScore(input)))
      } catch (error) {
        return failure(error)
      }
    },
  )

  server.registerTool(
    'score_info',
    {
      title: 'Inspect a score',
      description: 'Return a score overview: title, input format, parts with ids and names, measure / note counts and estimated duration in seconds.',
      inputSchema: scoreSource,
      annotations: { ...readOnly, title: 'Inspect a score' },
    },
    async (input) => {
      try {
        return text(scoreInfo(await loadScore(input)))
      } catch (error) {
        return failure(error)
      }
    },
  )

  server.registerTool(
    'convert_score',
    {
      title: 'Convert a score',
      description: 'Convert a score to MIDI (.mid), MusicXML (.xml), compressed MusicXML (.mxl) or ABC (.abc). Binary output is base64; text output also includes a text field. Use defaultTempo 120 when exporting MIDI.',
      inputSchema: scoreSource.extend({
        to: z.enum(CONVERT_TARGETS).describe('Target format: midi, xml, mxl or abc'),
      }),
      annotations: { ...readOnly, title: 'Convert a score' },
    },
    async ({ to, ...input }) => {
      try {
        return text(convertScore(await loadScore(input), to))
      } catch (error) {
        return failure(error)
      }
    },
  )

  server.registerTool(
    'list_operations',
    {
      title: 'List score edit operations',
      description: 'List every edit operation available in the MidiConverter editor, grouped by category. Each operation has an id, label, hint, an optional needs flag (note / part / measure) and its fields with types, defaults and choices. Call this before apply_operation.',
      inputSchema: z.object({}),
      annotations: { ...readOnly, title: 'List score edit operations' },
    },
    async () => text(listOperations()),
  )

  server.registerTool(
    'apply_operation',
    {
      title: 'Apply a score edit operation',
      description: 'Run one editor operation on a score and return the edited score in its original format, plus validation and the context used. The original score text is not modified: use the returned score for follow-up calls. Choose opId and fields from list_operations; set context.partIndex / measureIndex / noteIndex to target the edit.',
      inputSchema: scoreSource.extend({
        opId: z.string().describe('Operation id from list_operations, e.g. transpose, insertNote, setNotePitchBySemitone'),
        values: z.record(z.string(), z.unknown()).optional().describe('Operation field values, keyed by field key from list_operations'),
        context: contextInput.optional().describe('Target context (part / measure / note / pitch)'),
      }),
      annotations: { ...readOnly, title: 'Apply a score edit operation' },
    },
    async ({ opId, values, context, ...input }) => {
      try {
        const loaded = await loadScore(input)
        const applied = applyOperation(loaded, opId, values ?? {}, context ?? {})
        const serialized = serializeScore(applied.loaded)
        return text({
          opId: applied.id,
          label: applied.label,
          context: applied.context,
          validation: validateScore(applied.loaded),
          score: serialized.text ?? serialized.base64,
          encoding: serialized.text ? 'utf8' : 'base64',
          format: applied.loaded.format,
        })
      } catch (error) {
        return failure(error)
      }
    },
  )

  server.registerTool(
    'create_editor_link',
    {
      title: 'Open a score in the editor',
      description: 'Return a local MidiConverter editor URL that opens the score, laid out and editable, in the user browser. The score is compressed into the URL fragment, so nothing is uploaded or stored. Base URL defaults to the local web service at http://127.0.0.1:7002; pass the Electron custom scheme midi-converter://app/ for the desktop client.',
      inputSchema: scoreSource.extend({
        baseUrl: z.string().optional().describe('Editor base URL, default http://127.0.0.1:7002'),
      }),
      annotations: { ...readOnly, title: 'Open a score in the editor' },
    },
    async ({ baseUrl, ...input }) => {
      try {
        return text(createEditorLink(await loadScore(input), baseUrl ?? 'http://127.0.0.1:7002'))
      } catch (error) {
        return failure(error)
      }
    },
  )

  server.registerTool(
    'get_example',
    {
      title: 'Get an example score',
      description: 'Complete, working example scores in ABC notation (scale, twinkle, canon) to learn the format from or start editing. Without an id, lists the examples; with an id, returns the score text.',
      inputSchema: z.object({ id: z.string().optional().describe('Example id from the list; omit to list them') }),
      annotations: { ...readOnly, title: 'Get an example score' },
    },
    async ({ id }) => {
      try {
        return text(getExample(id))
      } catch (error) {
        return failure(error)
      }
    },
  )

  return server
}
