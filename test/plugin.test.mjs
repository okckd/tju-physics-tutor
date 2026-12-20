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
