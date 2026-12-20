import { LocalRecordStore, createRecordsTool } from './lib/records.js'
import { SYSTEM_GUIDANCE, createTutorSkill } from './lib/skill.js'

export const name = 'tju-physics-tutor'
export const inject = ['skills', 'systemPrompt', 'tools']

/**
 * Host entry. The registry resources are owned by this plugin's Cordis scope,
 * so disabling or removing the bundle withdraws the skill, guidance, and local
 * records tool automatically. Records themselves stay on this computer.
 */
export function apply(ctx) {
  ctx.skills.register(createTutorSkill())
  ctx.systemPrompt.section({
    name: 'tju-physics-tutor:activation',
    order: 650,
    text: SYSTEM_GUIDANCE,
  })
  ctx.tools.register(createRecordsTool(new LocalRecordStore()))
}
