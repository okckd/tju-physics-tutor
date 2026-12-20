import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { apply, inject, name } from '../index.js'
import {
  SKILL_CONTENT,
  SKILL_DESCRIPTION,
  SKILL_NAME,
  SYSTEM_GUIDANCE,
  createTutorSkill,
} from '../lib/skill.js'

const root = new URL('../', import.meta.url)

test('manifest points to existing entrypoints and identifies the bundle', () => {
  const manifest = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))
  assert.equal(manifest.name, '@okckd/tju-physics-tutor')
  assert.equal(manifest.version, '0.1.1')
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(manifest.engines.dsh, '^0.3.0-rc.4')

  for (const relative of [
    manifest.exports['.'],
    manifest.exports['./client'],
    manifest.exports['./icon'],
    manifest.dsh.bundle.patch,
  ]) {
    assert.ok(existsSync(fileURLToPath(new URL(relative, root))), relative)
  }
  for (const locale of ['zh.json', 'en.json']) {
    const value = JSON.parse(readFileSync(new URL(`locale/${locale}`, root), 'utf8'))
    assert.ok(value.meta.title)
    assert.ok(value.meta.description)
  }
})

test('runtime skill exposes both invocation paths and required teaching content', () => {
  const skill = createTutorSkill()
  assert.equal(skill.name, SKILL_NAME)
  assert.equal(skill.name, 'physics-tutor')
  assert.equal(skill.source, 'runtime')
  assert.equal(skill.description, SKILL_DESCRIPTION)
  assert.deepEqual(skill.invocation, { modelInvocable: true, userInvocable: true })
  assert.match(skill.description, /大学物理/)
  assert.match(skill.description, /习题/)
  assert.match(skill.description, /笔记/)
  assert.match(skill.description, /参考解答/)
  assert.match(skill.description, /提示/)
  assert.match(skill.description, /课后题、期末题/)

  for (const phrase of [
    '审题与建模',
    '分步解答',
    '重点公式与知识点',
    '适用条件',
    '举一反三',
    '同类练习',
    '精准定位困惑',
    '重难点清单',
    '典型例题',
    '参考解答',
    '不要编造定理',
    '质量检查',
  ]) {
    assert.ok(SKILL_CONTENT.includes(phrase), `missing: ${phrase}`)
  }
  assert.ok(SKILL_CONTENT.length > 2500, 'the skill should remain a complete teaching protocol')
})

test('default lesson starts with a hint and expands on a clear signal', () => {
  for (const phrase of [
    '引导优先，先递一小步',
    '默认先给一小步提示',
    '2～5 句',
    '不要给完整解题路线、关键方程链或最终答案',
    '还是不会',
    '完全没思路',
    '展开模式',
    '明确要求优先',
    '直接展开',
    '不要再重复原来的提示',
    '只要求梳理笔记',
  ]) {
    assert.ok(SKILL_CONTENT.includes(phrase), `missing hint-first rule: ${phrase}`)
  }
  assert.match(SKILL_CONTENT, /第一轮只给一点能让人动手的提示/)
  assert.match(SKILL_CONTENT, /该只给一小步提示时没有剧透，该展开时没有缺斤少两/)
})

test('teaching voice stays lively but bounded and rigorous', () => {
  for (const phrase of [
    '说话活泼',
    '像一位靠谱又好玩的学长或学姐',
    '先别急着把所有公式请出来，让受力图先发言',
    '表情符号不超过一两个',
    '不要堆网络烂梗',
    '鼓励要具体',
    '不因为要活泼而省略条件、推导或单位',
    '活泼但靠谱',
  ]) {
    assert.ok(SKILL_CONTENT.includes(phrase), `missing tone guidance: ${phrase}`)
  }
})

test('exercise difficulty is tiered around homework and finals', () => {
  for (const phrase of [
    '难度雷达：以课后题、期末题为主，按原题定档',
    '同级匹配',
    '默认不越级',
    '拿不准时按期末中等题处理',
    '课后 / 基础',
    '期末主力（默认档）',
    '考研 / 高阶',
    '竞赛 / 挑战',
    '课后题、普通期末题不配考研或竞赛题当主练习',
    '可选加餐最多一题',
    '用户明确说“来道更难的/考研题/竞赛题”',
    '不冒充某校往年真题，不编造出处',
    '典型例题的难度也按“难度雷达”定档',
  ]) {
    assert.ok(SKILL_CONTENT.includes(phrase), `missing difficulty guidance: ${phrase}`)
  }
})

test('host entry registers one scoped skill and one short activation section', () => {
  const registrations = []
  const sections = []
  const ctx = {
    skills: {
      register(skill) {
        registrations.push(skill)
        return () => {}
      },
    },
    systemPrompt: {
      section(section) {
        sections.push(section)
        return () => {}
      },
    },
  }

  apply(ctx)

  assert.equal(name, 'tju-physics-tutor')
  assert.deepEqual(inject, ['skills', 'systemPrompt'])
  assert.equal(registrations.length, 1)
  assert.equal(registrations[0].name, 'physics-tutor')
  assert.equal(sections.length, 1)
  assert.equal(sections[0].name, 'tju-physics-tutor:activation')
  assert.equal(sections[0].text, SYSTEM_GUIDANCE)
  assert.match(sections[0].text, /physics-tutor/)
  assert.ok(sections[0].text.length < SKILL_CONTENT.length / 10)
})
