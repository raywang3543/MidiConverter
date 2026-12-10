// MCP 服务端到端测试：用内存传输把真实 MCP 客户端连到工具实现。
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { inflateRawSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { loadMcpEntry } from './server.mjs'

let client
const textOf = (result) => (result.content ?? []).map((part) => part.text).join('')

before(async () => {
  const { createMcpServer } = await loadMcpEntry()
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await createMcpServer().connect(serverTransport)
  client = new Client({ name: 'test', version: '0' })
  await client.connect(clientTransport)
})

after(async () => {
  await client?.close()
})

test('列出全部工具与使用说明', async () => {
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map((tool) => tool.name).sort(), [
    'apply_operation',
    'convert_score',
    'create_editor_link',
    'get_example',
    'list_operations',
    'score_info',
    'validate_score',
  ])
  assert.match(client.getInstructions(), /create_editor_link/)
  for (const tool of tools) {
    assert.equal(tool.annotations.title, tool.title)
    assert.equal(tool.annotations.readOnlyHint, true)
  }
})

test('读取示例并校验乐谱', async () => {
  const example = await client.callTool({ name: 'get_example', arguments: { id: 'scale' } })
  const score = JSON.parse(textOf(example)).score
  assert.match(score, /X:1/)

  const validation = await client.callTool({ name: 'validate_score', arguments: { score } })
  assert.equal(JSON.parse(textOf(validation)).valid, true)

  const info = await client.callTool({ name: 'score_info', arguments: { score } })
  const overview = JSON.parse(textOf(info))
  assert.equal(overview.format, 'ABC notation')
  assert.ok(overview.notes > 0)
  assert.ok(overview.durationSec > 0)
})

test('转换为 MIDI 与 MusicXML', async () => {
  const { score } = JSON.parse(textOf(await client.callTool({ name: 'get_example', arguments: { id: 'twinkle' } })))
  const midi = await client.callTool({ name: 'convert_score', arguments: { score, to: 'midi' } })
  const midiResult = JSON.parse(textOf(midi))
  const bytes = Buffer.from(midiResult.base64, 'base64')
  assert.equal(bytes.subarray(0, 4).toString('ascii'), 'MThd')
  assert.ok(midiResult.durationSec > 0)

  const xml = await client.callTool({ name: 'convert_score', arguments: { score, to: 'xml' } })
  assert.match(JSON.parse(textOf(xml)).text, /score-partwise/)
})

test('列出并执行编辑操作', async () => {
  const listed = JSON.parse(textOf(await client.callTool({ name: 'list_operations', arguments: {} })))
  const ops = listed.flatMap((group) => group.operations)
  assert.ok(ops.find((op) => op.id === 'transpose'))

  const { score } = JSON.parse(textOf(await client.callTool({ name: 'get_example', arguments: { id: 'scale' } })))
  const edited = await client.callTool({
    name: 'apply_operation',
    arguments: { score, opId: 'transpose', values: { semitones: 2 } },
  })
  const result = JSON.parse(textOf(edited))
  assert.equal(result.opId, 'transpose')
  assert.notEqual(result.score, score)
  assert.equal(result.validation.valid, true)
})

test('生成可还原的编辑器链接', async () => {
  const { score } = JSON.parse(textOf(await client.callTool({ name: 'get_example', arguments: { id: 'scale' } })))
  const linked = await client.callTool({ name: 'create_editor_link', arguments: { score } })
  const { url } = JSON.parse(textOf(linked))
  const encoded = url.split('#score=')[1]
  assert.ok(encoded)
  const payload = JSON.parse(inflateRawSync(Buffer.from(encoded, 'base64url')).toString('utf8'))
  assert.equal(payload.v, 1)
  assert.equal(payload.format, 'abc')
  assert.match(Buffer.from(payload.data, 'base64').toString('utf8'), /X:1/)
})

test('错误参数返回 isError', async () => {
  const bad = await client.callTool({
    name: 'apply_operation',
    arguments: { score: 'X:1\nK:C\nC D E F|', opId: 'not-an-operation' },
  })
  assert.equal(bad.isError, true)
  assert.match(textOf(bad), /list_operations/)
})

test('stdio 启动器可被真实客户端连接', async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('./server.mjs', import.meta.url))],
  })
  const stdioClient = new Client({ name: 'stdio-test', version: '0' })
  try {
    await stdioClient.connect(transport)
    const { tools } = await stdioClient.listTools()
    assert.ok(tools.length >= 7)
    const result = await stdioClient.callTool({ name: 'get_example', arguments: { id: 'scale' } })
    assert.match(textOf(result), /X:1/)
  } finally {
    await stdioClient.close()
  }
})
