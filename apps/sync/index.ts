import { createServer } from 'node:http'
import { Server } from '@hocuspocus/server'
import * as Y from 'yjs'

const server = new Server({
  port: 1234,
  async onAuthenticate({ token, documentName, connectionConfig }) {
    const res = await fetch("http://127.0.0.1:8080/api/me", {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error("Not logged in");
    const me = (await res.json()) as { board_id: string; role: string };
    if (me.board_id !== documentName) throw new Error("Wrong board");
    connectionConfig.readOnly = me.role === "viewer" || me.role === "commenter";
  },
});
server.listen();  

// Keep each board open in memory (saving to the database comes in Step 6)
const boards = new Map<string, any>()
function open(board: string) {
  if (!boards.has(board)) boards.set(board, server.hocuspocus.openDirectConnection(board))
  return boards.get(board)
}

const types = ['sticky', 'rect', 'ellipse', 'text', 'connector', 'frame']

function setText(text: Y.Text, next: string) {
  const old = text.toString()
  let s = 0, e = 0
  while (s < old.length && old[s] === next[s]) s++
  while (e < old.length - s && e < next.length - s && old.at(-1 - e) === next.at(-1 - e)) e++
  text.delete(s, old.length - s - e)
  text.insert(s, next.slice(s, next.length - e))
}

createServer(async (req, res) => {
  const send = (status: number, body: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(body))
  }
  try {
    const [, , board, , id] = req.url!.split('/')
    let raw = ''
    req.setEncoding('utf8')
    for await (const chunk of req) raw += chunk
    const b = raw ? JSON.parse(raw) : {}

    const badNumber = ['x', 'y', 'w', 'h'].some((k) => k in b && !Number.isFinite(b[k]))
    const badText = 'text' in b && typeof b.text !== 'string'
    if (badNumber || badText || (req.method === 'POST' && !types.includes(b.type)))
      return send(400, { error: 'invalid input' })

    const connection = await open(board)
    let status = 200
    let result: unknown = {}

    await connection.transact((doc: Y.Doc) => {
      const objects = doc.getMap<Y.Map<any>>('objects')
      if (req.method === 'GET') {
        result = {
          objects: [...objects].map(([key, o]) => ({
            id: key, type: o.get('type'), ...o.get('pos'), ...o.get('size'),
            text: o.get('text').toString(), from: o.get('from'), to: o.get('to'),
          })),
        }
      } else if (req.method === 'POST') {
        const newId = crypto.randomUUID()
        const o = new Y.Map<any>()
        o.set('type', b.type)
        o.set('pos', { x: b.x ?? 0, y: b.y ?? 0 })
        o.set('size', { w: b.w ?? 120, h: b.h ?? 120 })
        o.set('text', new Y.Text(b.text ?? ''))
        if (b.from) o.set('from', b.from)
        if (b.to) o.set('to', b.to)
        objects.set(newId, o)
        result = { id: newId }
      } else {
        const o = objects.get(id)
        if (!o) {
          status = 404
          result = { error: 'not found' }
          return
        }
        if ('x' in b || 'y' in b) o.set('pos', { ...o.get('pos'), ...('x' in b && { x: b.x }), ...('y' in b && { y: b.y }) })
        if ('w' in b || 'h' in b) o.set('size', { ...o.get('size'), ...('w' in b && { w: b.w }), ...('h' in b && { h: b.h }) })
        if ('text' in b) setText(o.get('text'), b.text)
        result = { id }
      }
    })
    send(status, result)
  } catch {
    send(400, { error: 'bad request' })
  }
}).listen(1235, '127.0.0.1')