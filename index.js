import { SYSTEM_GUIDANCE, createTutorSkill } from './lib/skill.js'

export const name = 'tju-physics-tutor'
export const inject = ['skills', 'systemPrompt']

/**
 * Host entry. The registry resources are owned by this plugin's Cordis scope,
 * so disabling or removing the bundle withdraws both of them automatically.
 */
export function apply(ctx) {
  ctx.skills.register(createTutorSkill())
  ctx.systemPrompt.section({
    name: 'tju-physics-tutor:activation',
    order: 650,
    text: SYSTEM_GUIDANCE,
  })
}
