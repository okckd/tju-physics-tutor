/**
 * Local, textbook-neutral learning records for the DSH host plugin.
 *
 * The plugin owns one small JSON file under the user's DSH home. Records hold
 * concise study takeaways, not raw conversation exports, images, or credentials.
 */
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

export const RECORD_SCHEMA_VERSION = 1
export const RECORD_DIR_NAME = 'tju-physics-tutor'
export const RECORD_FILENAME = 'learning-records.json'
export const MAX_RECORDS = 500
export const DEFAULT_LIST_LIMIT = 5
export const MAX_LIST_LIMIT = 20

export const RECORD_MODES = ['exercise', 'note']
export const MODE_LABELS = { exercise: '习题', note: '笔记' }
export const RECORD_DIFFICULTIES = ['未标注', '课后基础', '期末综合', '考研提高', '竞赛挑战']
export const RECORD_MASTERIES = ['待观察', '需巩固', '有进步', '已掌握']

export const COUNT_LIMITS = {
  title: 120,
  topic: 60,
  textbook: 100,
  summary: 500,
  formulas: 5,
  formula: 120,
  weakPoints: 6,
  weakPoint: 160,
  nextStep: 240,
  query: 80,
}

export class RecordError extends Error {
  constructor(message, code = 'RECORD_ERROR') {
    super(message)
    this.name = 'RecordError'
    this.code = code
  }
}

/**
 * Default file: $DSH_HOME/tju-physics-tutor/learning-records.json.
 * TJU_PHYSICS_TUTOR_DATA_DIR is an explicit override useful for tests and
 * advanced local setups. The override names a directory, not a file.
 */
export function resolveRecordFilePath(env = process.env, homeDirectory = homedir()) {
  const override = clean(env.TJU_PHYSICS_TUTOR_DATA_DIR)
  if (override) return join(resolve(override), RECORD_FILENAME)
  const dshHome = clean(env.DSH_HOME) || join(homeDirectory, '.dsh')
  return join(resolve(dshHome), RECORD_DIR_NAME, RECORD_FILENAME)
}

function clean(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function plainText(value, label, max, { required = false } = {}) {
  if (value === undefined || value === null) {
    if (required) throw new RecordError(`${label} 不能为空。`)
    return ''
  }
  if (typeof value !== 'string') throw new RecordError(`${label}必须是文本。`)
  // Records are single-line fields. Collapse layout whitespace so a note
  // cannot masquerade as headings or extra records when it is displayed.
  const text = value.replace(/\s+/g, ' ').trim()
  if (required && !text) throw new RecordError(`${label} 不能为空。`)
  if (text.length > max) throw new RecordError(`${label} 最多 ${max} 个字符，请写得更短一些。`)
  return text
}

function stringList(value, label, maxItems, maxChars) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new RecordError(`${label} 必须是字符串数组。`)
  if (value.length > maxItems) throw new RecordError(`${label} 最多 ${maxItems} 项。`)
  const items = []
  for (const entry of value) {
    const text = plainText(entry, `${label}的每一项`, maxChars)
    if (text && !items.includes(text)) items.push(text)
  }
  return items
}

function requiredEnum(value, values, label) {
  if (!values.includes(value)) throw new RecordError(`${label} 必须是 ${values.join('、')} 之一。`)
  return value
}

/**
 * Normalize a save/update payload. On update, the caller has already merged
 * the existing record underneath provided fields.
 */
export function normalizeRecordInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RecordError('记录内容格式不正确。')
  }
  return {
    mode: requiredEnum(input.mode, RECORD_MODES, 'mode'),
    title: plainText(input.title, 'title', COUNT_LIMITS.title, { required: true }),
    topic: plainText(input.topic, 'topic', COUNT_LIMITS.topic, { required: true }),
    textbook: plainText(input.textbook, 'textbook', COUNT_LIMITS.textbook),
    difficulty: input.difficulty === undefined ? '未标注' : requiredEnum(input.difficulty, RECORD_DIFFICULTIES, 'difficulty'),
    mastery: input.mastery === undefined ? '待观察' : requiredEnum(input.mastery, RECORD_MASTERIES, 'mastery'),
    summary: plainText(input.summary, 'summary', COUNT_LIMITS.summary),
    formulas: stringList(input.formulas, 'formulas', COUNT_LIMITS.formulas, COUNT_LIMITS.formula),
    weakPoints: stringList(input.weakPoints, 'weakPoints', COUNT_LIMITS.weakPoints, COUNT_LIMITS.weakPoint),
    nextStep: plainText(input.nextStep, 'nextStep', COUNT_LIMITS.nextStep),
  }
}

function validId(value) {
  return typeof value === 'string' && /^rec_[0-9a-f-]{36}$/i.test(value.trim())
}

function providedFields(input) {
  const fields = {}
  for (const key of ['mode', 'title', 'topic', 'textbook', 'difficulty', 'mastery', 'summary', 'formulas', 'weakPoints', 'nextStep']) {
    if (input[key] !== undefined) fields[key] = input[key]
  }
  return fields
}

function isRecordShape(record) {
  return Boolean(
    record && typeof record === 'object' &&
    typeof record.id === 'string' && record.id.startsWith('rec_') &&
    RECORD_MODES.includes(record.mode) &&
    typeof record.title === 'string' && typeof record.topic === 'string' &&
    typeof record.textbook === 'string' && typeof record.summary === 'string' && typeof record.nextStep === 'string' &&
    typeof record.createdAt === 'string' && typeof record.updatedAt === 'string' &&
    RECORD_DIFFICULTIES.includes(record.difficulty) && RECORD_MASTERIES.includes(record.mastery) &&
    Array.isArray(record.formulas) && record.formulas.every((entry) => typeof entry === 'string') &&
    Array.isArray(record.weakPoints) && record.weakPoints.every((entry) => typeof entry === 'string')
  )
}

function emptyBook(now) {
  return { schemaVersion: RECORD_SCHEMA_VERSION, createdAt: now, updatedAt: now, records: [] }
}

function readableDate(iso) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('zh-CN', { hour12: false })
}

function formatList(store, result, filters) {
  const { total, counts, records, matched } = result
  const lines = [`本机学习记录：共 ${total} 条（习题 ${counts.exercise}，笔记 ${counts.note}）。`]
  if (records.length === 0) {
    if (total === 0) lines.push('还没有保存过学习记录。')
    else lines.push(`没有找到符合当前筛选条件的记录（筛选前共 ${total} 条）。`)
    lines.push(`保存位置：${store.filePath}`)
    return lines.join('\n')
  }
  if (filters.query || filters.mode) {
    lines.push(`筛选结果：${matched} 条，按最近更新显示 ${records.length} 条。`)
  }
  records.forEach((record, index) => {
    lines.push('')
    lines.push(`${index + 1}. ${record.title}`)
    lines.push(`   id：${record.id}`)
    const tags = [
      readableDate(record.updatedAt),
      MODE_LABELS[record.mode],
      `难度：${record.difficulty}`,
      `主题：${record.topic}`,
      `掌握：${record.mastery}`,
    ]
    if (record.textbook) tags.push(`教材：${record.textbook}`)
    lines.push(`   ${tags.join(' · ')}`)
    if (record.summary) lines.push(`   摘要：${record.summary}`)
    if (record.weakPoints.length) lines.push(`   卡点/易错：${record.weakPoints.join('；')}`)
    if (record.formulas.length) lines.push(`   关键公式：${record.formulas.join('；')}`)
    if (record.nextStep) lines.push(`   下一步：${record.nextStep}`)
  })
  lines.push('')
  lines.push(`保存位置：${store.filePath}`)
  return lines.join('\n')
}

/**
 * One store owns one file and serializes writes in-process. Saves write a
 * sibling temporary file then rename it over the target, so an interrupted
 * write does not truncate the previous records.
 */
export class LocalRecordStore {
  constructor(filePath = resolveRecordFilePath(), { maxRecords = MAX_RECORDS } = {}) {
    if (typeof filePath !== 'string' || !filePath.trim()) throw new RecordError('学习记录文件路径不能为空。')
    if (!Number.isInteger(maxRecords) || maxRecords < 1) throw new RecordError('maxRecords 必须是正整数。')
    this.filePath = resolve(filePath)
    this.maxRecords = maxRecords
    this._tail = Promise.resolve()
  }

  _exclusive(task) {
    const next = this._tail.then(task, task)
    this._tail = next.then(() => undefined, () => undefined)
    return next
  }

  async _readUnlocked() {
    let raw
    try {
      raw = await readFile(this.filePath, 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') return emptyBook(new Date().toISOString())
      throw new RecordError(`读取本机学习记录失败（${this.filePath}）：${error.message}`, 'READ_FAILED')
    }
    let data
    try {
      data = JSON.parse(raw)
    } catch {
      throw new RecordError(`本机学习记录文件不是有效的 JSON（${this.filePath}）。原文件没有被改动；请先备份后修复或移走它。`, 'CORRUPT_FILE')
    }
    if (!data || data.schemaVersion !== RECORD_SCHEMA_VERSION || !Array.isArray(data.records) || !data.records.every(isRecordShape)) {
      throw new RecordError(`本机学习记录文件损坏或版本不受支持（${this.filePath}）。原文件没有被改动；请先备份后修复或移走它。`, 'CORRUPT_FILE')
    }
    return data
  }

  async _writeUnlocked(data) {
    await mkdir(dirname(this.filePath), { recursive: true, mode: 0o700 })
    const temporary = `${this.filePath}.${process.pid}.${randomUUID()}.tmp`
    try {
      await writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
      await rename(temporary, this.filePath)
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => {})
      throw new RecordError(`写入本机学习记录失败（${this.filePath}）：${error.message}`, 'WRITE_FAILED')
    }
  }

  /**
   * Save a new record, or update one when input.id names an existing record.
   * Updating only changes the fields supplied; arrays supplied as [] clear.
   */
  async save(input) {
    return this._exclusive(async () => {
      const data = await this._readUnlocked()
      const now = new Date().toISOString()
      const id = clean(input?.id)
      let existingIndex = -1
      if (id) {
        if (!validId(id)) throw new RecordError('id 格式不正确，请使用 list 返回的记录 id。')
        existingIndex = data.records.findIndex((record) => record.id === id)
        if (existingIndex < 0) throw new RecordError(`没有找到记录 ${id}，请先用 list 查看当前记录 id。`, 'RECORD_NOT_FOUND')
      }

      let normalized
      let record
      let updated = false
      if (existingIndex >= 0) {
        const previous = data.records[existingIndex]
        normalized = normalizeRecordInput({ ...previous, ...providedFields(input) })
        record = { ...previous, ...normalized, id: previous.id, createdAt: previous.createdAt, updatedAt: now }
        data.records[existingIndex] = record
        updated = true
      } else {
        normalized = normalizeRecordInput(input)
        record = { ...normalized, id: `rec_${randomUUID()}`, createdAt: now, updatedAt: now }
        data.records.push(record)
      }

      const removed = []
      if (data.records.length > this.maxRecords) {
        // New records append in creation order. Oldest entries are trimmed first.
        removed.push(...data.records.splice(0, data.records.length - this.maxRecords))
      }
      data.updatedAt = now
      await this._writeUnlocked(data)
      return { record, updated, total: data.records.length, removed: removed.map((entry) => ({ id: entry.id, title: entry.title })) }
    })
  }

  async list(filters = {}) {
    return this._exclusive(async () => {
      const data = await this._readUnlocked()
      filters = filters || {}
      const mode = filters.mode === undefined || filters.mode === '' ? undefined : requiredEnum(filters.mode, RECORD_MODES, 'mode')
      const query = plainText(filters.query, 'query', COUNT_LIMITS.query).normalize('NFKC').toLowerCase()
      const limit = filters.limit === undefined ? DEFAULT_LIST_LIMIT : filters.limit
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIST_LIMIT) {
        throw new RecordError(`limit 必须是 1～${MAX_LIST_LIMIT} 的整数。`)
      }
      const counts = { exercise: 0, note: 0 }
      for (const record of data.records) counts[record.mode] += 1
      const matched = data.records.filter((record) => {
        if (mode && record.mode !== mode) return false
        if (!query) return true
        const haystack = [record.title, record.topic, record.textbook, record.summary, record.nextStep, ...record.formulas, ...record.weakPoints]
        return haystack.join('\n').normalize('NFKC').toLowerCase().includes(query)
      })
      matched.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.createdAt.localeCompare(a.createdAt))
      return { total: data.records.length, matched: matched.length, counts, records: matched.slice(0, limit), filters: { query: filters.query?.trim?.() || '', mode: mode || '', limit } }
    })
  }

  async delete(id) {
    return this._exclusive(async () => {
      const value = clean(id)
      if (!validId(value)) throw new RecordError('请提供 list 返回的记录 id。')
      const data = await this._readUnlocked()
      const index = data.records.findIndex((record) => record.id === value)
      if (index < 0) return { deleted: false, total: data.records.length }
      const [removed] = data.records.splice(index, 1)
      data.updatedAt = new Date().toISOString()
      await this._writeUnlocked(data)
      return { deleted: true, removed, total: data.records.length }
    })
  }

  async clear() {
    return this._exclusive(async () => {
      const data = await this._readUnlocked()
      const removed = data.records.length
      if (removed === 0) return { removed: 0, total: 0 }
      data.records = []
      data.updatedAt = new Date().toISOString()
      await this._writeUnlocked(data)
      return { removed, total: 0 }
    })
  }
}

const RECORD_PARAMETERS = {
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: ['save', 'list', 'delete', 'clear'],
      description: 'save 保存或更新一条记录；list 查看或搜索；delete 删除指定一条；clear 清空全部。',
    },
    id: {
      type: 'string',
      maxLength: 80,
      description: 'save 时填写现有记录 id 表示局部更新（只需给要改的字段）；delete 时必填。list 返回的 id。',
    },
    mode: {
      type: 'string',
      enum: RECORD_MODES,
      description: 'exercise=习题；note=笔记。新建记录必填；list 可按此筛选。',
    },
    title: {
      type: 'string',
      maxLength: COUNT_LIMITS.title,
      description: '简短可区分的标题，例如“刚体转动：细杆绕端点下摆”。新建记录必填。',
    },
    topic: {
      type: 'string',
      maxLength: COUNT_LIMITS.topic,
      description: '教材无关的知识点标签，例如“刚体定轴转动”“高斯定理”。新建记录必填，不写教材章节号。',
    },
    textbook: {
      type: 'string',
      maxLength: COUNT_LIMITS.textbook,
      description: '可选。仅当用户主动说起教材名/版本时填写；不知道就省略，不猜测、不要求统一教材。',
    },
    difficulty: {
      type: 'string',
      enum: RECORD_DIFFICULTIES,
      description: '可选，默认“未标注”。',
    },
    mastery: {
      type: 'string',
      enum: RECORD_MASTERIES,
      description: '可选，默认“待观察”。按学生这次表现如实填写，不要擅自判定已掌握。',
    },
    summary: {
      type: 'string',
      maxLength: COUNT_LIMITS.summary,
      description: '可选。这次学习的要点/结论，写简短摘要，不要粘贴整段对话、题目原文或图片。',
    },
    formulas: {
      type: 'array',
      items: { type: 'string', maxLength: COUNT_LIMITS.formula },
      maxItems: COUNT_LIMITS.formulas,
      description: '可选。最关键的公式，只记承重式子。',
    },
    weakPoints: {
      type: 'array',
      items: { type: 'string', maxLength: COUNT_LIMITS.weakPoint },
      maxItems: COUNT_LIMITS.weakPoints,
      description: '可选。具体卡点或易错点。',
    },
    nextStep: {
      type: 'string',
      maxLength: COUNT_LIMITS.nextStep,
      description: '可选。一条具体的下一步复习/练习建议。',
    },
    query: {
      type: 'string',
      maxLength: COUNT_LIMITS.query,
      description: 'list 可选。按标题、主题、摘要、公式或卡点做关键词筛选。',
    },
    limit: {
      type: 'integer',
      minimum: 1,
      maximum: MAX_LIST_LIMIT,
      description: 'list 可选，默认 5 条，最多 20 条。',
    },
    confirm: {
      type: 'boolean',
      description: '仅 delete / clear 使用。必须由用户明确要求删除后才设为 true。',
    },
  },
  required: ['action'],
  additionalProperties: false,
}

/**
 * Plain DSH tool definition. Keeping it dependency-free lets the bundle remain
 * a zero-install host-only package, while DSH validates and renders the schema.
 */
export function createRecordsTool(store = new LocalRecordStore(resolveRecordFilePath())) {
  return {
    name: 'physics_tutor_records',
    description: [
      '管理大学物理伴学的本机学习记录。save 在一个学习单元有明确收获/结论时保存，或带 id 更新；一题或一段笔记通常只留一条记录，不要每轮都新增。',
      'list 用于查看、搜索学习历史、错题或根据薄弱点继续练习；delete/clear 只在用户明确要求删除本机记录时使用。',
      '记录只保存在当前电脑的 DSH 数据目录，不上传。教材是可选上下文：只记录用户主动提到的教材名/版本，不猜测、不要求用户统一教材。',
    ].join(''),
    parameters: RECORD_PARAMETERS,
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args = {}) {
      try {
        switch (args.action) {
          case 'save': {
            const result = await store.save(args)
            const status = result.updated ? '已更新' : '已保存'
            const extras = []
            if (result.removed.length) extras.push(`本机记录达到上限 ${store.maxRecords} 条，已自动移除最旧的 ${result.removed.length} 条：${result.removed.map((item) => item.title).join('；')}。`)
            return [
              `${status}本机学习记录 ${result.record.id}：《${result.record.title}》（${MODE_LABELS[result.record.mode]} · 主题：${result.record.topic} · 掌握：${result.record.mastery}）。`,
              `当前共 ${result.total} 条；只保存在本机：${store.filePath}`,
              ...extras,
            ].join('\n')
          }
          case 'list': {
            const result = await store.list(args)
            return formatList(store, result, result.filters)
          }
          case 'delete': {
            if (args.confirm !== true) return '没有删除记录。删除是敏感操作：只有用户明确要求删除时才可把 confirm 设为 true，并给出 list 返回的记录 id。'
            if (!args.id) return '没有删除记录：delete 需要提供 list 返回的记录 id。'
            const result = await store.delete(args.id)
            return result.deleted
              ? `已删除本机学习记录《${result.removed.title}》（${args.id}）。当前还剩 ${result.total} 条。`
              : `没有找到记录 ${args.id}，当前记录数 ${result.total}。没有删除任何内容。`
          }
          case 'clear': {
            if (args.confirm !== true) return '没有清空记录。清空全部本机学习记录必须基于用户明确要求，并把 confirm 设为 true。'
            const result = await store.clear()
            return result.removed
              ? `已清空本机全部学习记录，共移除 ${result.removed} 条。`
              : '本机没有可清空的学习记录。'
          }
          default:
            return 'action 必须是 save、list、delete 或 clear 之一。'
        }
      } catch (error) {
        if (error instanceof RecordError) return `学习记录操作未完成：${error.message}`
        throw error
      }
    },
  }
}
