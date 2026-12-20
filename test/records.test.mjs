import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'

import {
  LocalRecordStore,
  MAX_RECORDS,
  RECORD_DIFFICULTIES,
  RECORD_FILENAME,
  RECORD_MASTERIES,
  RecordError,
  createRecordsTool,
  resolveRecordFilePath,
} from '../lib/records.js'

async function withTempDir(run) {
  const directory = await mkdtemp(join(tmpdir(), 'tju-physics-tutor-test-'))
  try {
    await run(directory)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

test('record path defaults under the local DSH home and supports an isolated data-directory override', () => {
  const home = join(tmpdir(), 'sample-home')
  const defaultPath = resolveRecordFilePath({}, home)
  assert.equal(defaultPath, join(resolve(home), '.dsh', 'tju-physics-tutor', RECORD_FILENAME))

  const customHome = join(tmpdir(), 'custom-dsh-home')
  assert.equal(resolveRecordFilePath({ DSH_HOME: customHome }, home), join(resolve(customHome), 'tju-physics-tutor', RECORD_FILENAME))

  const override = join(tmpdir(), 'custom-records')
  assert.equal(resolveRecordFilePath({ TJU_PHYSICS_TUTOR_DATA_DIR: override, DSH_HOME: customHome }, home), join(resolve(override), RECORD_FILENAME))
})

test('local records persist, search, update in place, delete, and clear', async () => {
  await withTempDir(async (directory) => {
    const filePath = join(directory, 'nested', RECORD_FILENAME)
    const store = new LocalRecordStore(filePath)

    const first = await store.save({
      mode: 'exercise',
      title: '刚体转动：细杆绕端点下摆',
      topic: '刚体定轴转动',
      difficulty: '期末综合',
      mastery: '需巩固',
      summary: '先选系统，再列转动定律。\n\n别把角速度和线速度混用。',
      formulas: ['τ = Iα', 'M = r × F'],
      weakPoints: ['转动惯量的转轴选错'],
      nextStep: '重做同模型的杆下摆变式',
    })
    assert.equal(first.updated, false)
    assert.match(first.record.id, /^rec_[0-9a-f-]{36}$/)
    assert.equal(first.record.textbook, '')
    assert.equal(first.record.summary, '先选系统，再列转动定律。 别把角速度和线速度混用。')
    assert.equal(first.total, 1)

    const second = await store.save({
      mode: 'note',
      title: '高斯定理：对称性怎么用',
      topic: '静电场高斯定理',
      textbook: '用户自述的校本讲义',
      mastery: '有进步',
      summary: '先看电荷对称性，再选高斯面。',
      formulas: ['∮E·dS = q内/ε0'],
      weakPoints: ['把高斯面上的场强当常数前没有验证对称性'],
    })
    assert.equal(second.updated, false)

    const persisted = JSON.parse(await readFile(filePath, 'utf8'))
    assert.equal(persisted.schemaVersion, 1)
    assert.equal(persisted.records.length, 2)
    assert.equal(persisted.records[0].title, first.record.title)

    // A fresh store instance sees the same on-disk records across sessions/restarts.
    const reopened = new LocalRecordStore(filePath)
    const searched = await reopened.list({ query: '高斯', limit: 5 })
    assert.equal(searched.total, 2)
    assert.equal(searched.matched, 1)
    assert.deepEqual(searched.counts, { exercise: 1, note: 1 })
    assert.equal(searched.records[0].id, second.record.id)
    assert.equal((await reopened.list({ mode: 'exercise' })).records[0].id, first.record.id)
    assert.equal((await reopened.list({ query: '不存在的关键词' })).matched, 0)

    await delay(8)
    const updated = await reopened.save({ id: first.record.id, mastery: '有进步', weakPoints: ['已把转轴写清'] })
    assert.equal(updated.updated, true)
    assert.equal(updated.total, 2)
    assert.equal(updated.record.mastery, '有进步')
    assert.equal(updated.record.title, first.record.title)
    assert.equal(updated.record.topic, first.record.topic)
    assert.deepEqual(updated.record.formulas, first.record.formulas)
    assert.deepEqual(updated.record.weakPoints, ['已把转轴写清'])
    assert.equal(updated.record.createdAt, first.record.createdAt)
    assert.ok(updated.record.updatedAt > first.record.updatedAt)

    const afterUpdate = await reopened.list()
    assert.equal(afterUpdate.records[0].id, first.record.id, 'updated record should be listed first')
    assert.equal(afterUpdate.records.length, 2)

    const removed = await reopened.delete(first.record.id)
    assert.equal(removed.deleted, true)
    assert.equal(removed.total, 1)
    assert.equal((await new LocalRecordStore(filePath).list()).records[0].id, second.record.id)

    const cleared = await reopened.clear()
    assert.equal(cleared.removed, 1)
    assert.equal(cleared.total, 0)
    assert.equal((await new LocalRecordStore(filePath).list()).total, 0)
    assert.equal((await reopened.clear()).removed, 0)
  })
})

test('local record validation rejects oversized or invalid fields and missing update ids without writing', async () => {
  await withTempDir(async (directory) => {
    const store = new LocalRecordStore(join(directory, RECORD_FILENAME))
    await assert.rejects(
      () => store.save({ mode: 'exercise', title: 'x'.repeat(121), topic: '力学' }),
      (error) => error instanceof RecordError && error.message.includes('title 最多 120 个字符'),
    )
    await assert.rejects(
      () => store.save({ mode: 'video', title: 'x', topic: '力学' }),
      (error) => error instanceof RecordError && error.message.includes('mode 必须是'),
    )
    await assert.rejects(
      () => store.save({ mode: 'note', title: 'x', topic: '力学', id: 'rec_00000000-0000-0000-0000-000000000000' }),
      (error) => error instanceof RecordError && error.code === 'RECORD_NOT_FOUND',
    )
    assert.equal((await store.list()).total, 0)
  })
})

test('concurrent saves are serialized and retain every record', async () => {
  await withTempDir(async (directory) => {
    const filePath = join(directory, RECORD_FILENAME)
    const store = new LocalRecordStore(filePath)
    const results = await Promise.all(Array.from({ length: 8 }, (_, index) => store.save({
      mode: 'exercise',
      title: `并发记录 ${index + 1}`,
      topic: '机械振动',
    })))
    assert.equal(new Set(results.map((result) => result.record.id)).size, 8)
    const persisted = JSON.parse(await readFile(filePath, 'utf8'))
    assert.equal(persisted.records.length, 8)
    assert.equal(results.at(-1).total, 8)
  })
})

test('retention trims only the oldest records and reports what was removed', async () => {
  await withTempDir(async (directory) => {
    const store = new LocalRecordStore(join(directory, RECORD_FILENAME), { maxRecords: 2 })
    await store.save({ mode: 'note', title: '第一条', topic: '波动光学' })
    await delay(2)
    await store.save({ mode: 'note', title: '第二条', topic: '波动光学' })
    await delay(2)
    const third = await store.save({ mode: 'note', title: '第三条', topic: '波动光学' })
    assert.equal(third.total, 2)
    assert.deepEqual(third.removed.map((record) => record.title), ['第一条'])
    const titles = (await store.list()).records.map((record) => record.title).sort()
    assert.deepEqual(titles, ['第三条', '第二条'])
    assert.equal(MAX_RECORDS, 500)
  })
})

test('a corrupt record file is reported and never silently overwritten', async () => {
  await withTempDir(async (directory) => {
    const filePath = join(directory, RECORD_FILENAME)
    await writeFile(filePath, '{broken', 'utf8')
    const store = new LocalRecordStore(filePath)
    await assert.rejects(
      () => store.list(),
      (error) => error instanceof RecordError && error.code === 'CORRUPT_FILE',
    )
    await assert.rejects(
      () => store.save({ mode: 'exercise', title: '不会覆盖', topic: '力学' }),
      (error) => error instanceof RecordError && error.code === 'CORRUPT_FILE',
    )
    assert.equal(await readFile(filePath, 'utf8'), '{broken')
  })
})

test('records tool schema is textbook-optional and destructive actions require explicit confirmation', async () => {
  await withTempDir(async (directory) => {
    const store = new LocalRecordStore(join(directory, RECORD_FILENAME))
    const tool = createRecordsTool(store)
    assert.equal(tool.name, 'physics_tutor_records')
    assert.deepEqual(tool.parameters.required, ['action'])
    assert.equal(tool.parameters.properties.textbook.required, undefined)
    assert.ok(!tool.parameters.required.includes('textbook'))
    assert.deepEqual(tool.parameters.properties.difficulty.enum, RECORD_DIFFICULTIES)
    assert.deepEqual(tool.parameters.properties.mastery.enum, RECORD_MASTERIES)
    assert.deepEqual(tool.output.render({}, '示例输出'), [{ type: 'text', text: '示例输出' }])

    const empty = await tool.execute({ action: 'list' })
    assert.match(empty, /还没有保存过学习记录/)
    assert.match(empty, new RegExp(RECORD_FILENAME.replace('.', '\\.')))

    const invalid = await tool.execute({ action: 'save', mode: 'exercise', title: '缺主题' })
    assert.match(invalid, /学习记录操作未完成.*topic 不能为空/)
    assert.equal((await store.list()).total, 0)

    const saved = await tool.execute({
      action: 'save',
      mode: 'exercise',
      title: '电势：沿路径积分',
      topic: '静电场电势',
      difficulty: '课后基础',
      mastery: '待观察',
      summary: '电势差只与两端有关，路径选取可简化。',
      formulas: ['Uab = ∫a→b E·dl'],
      weakPoints: ['把电势与场强大小直接绑定'],
      nextStep: '先判断场强是否只沿一个方向',
    })
    assert.match(saved, /已保存本机学习记录/)
    assert.match(saved, /只保存在本机/)
    const id = saved.match(/已保存本机学习记录 (rec_[0-9a-f-]{36})/)?.[1]
    assert.ok(id, 'save confirmation should include the new id')
    const listed = await tool.execute({ action: 'list', query: '电势', mode: 'exercise' })
    assert.match(listed, new RegExp(id))
    assert.match(listed, /主题：静电场电势/)
    assert.match(listed, /卡点\/易错：把电势与场强大小直接绑定/)
    assert.doesNotMatch(listed, /教材：/, 'textbook must stay absent when the user did not mention one')

    const deleteWithoutConsent = await tool.execute({ action: 'delete', id })
    assert.match(deleteWithoutConsent, /没有删除记录/)
    const clearWithoutConsent = await tool.execute({ action: 'clear' })
    assert.match(clearWithoutConsent, /没有清空记录/)
    assert.equal((await store.list()).total, 1)

    const deleted = await tool.execute({ action: 'delete', id, confirm: true })
    assert.match(deleted, /已删除本机学习记录/)
    assert.equal((await store.list()).total, 0)

    await tool.execute({ action: 'save', mode: 'note', title: '笔记一', topic: '电磁感应' })
    await tool.execute({ action: 'save', mode: 'note', title: '笔记二', topic: '电磁感应' })
    const cleared = await tool.execute({ action: 'clear', confirm: true })
    assert.match(cleared, /共移除 2 条/)
    assert.equal((await store.list()).total, 0)
  })
})
