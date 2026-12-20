/**
 * Web decoration: a quiet, non-interactive reminder below the composer.
 * It never intercepts input and has no dependency outside the injected slot.
 */
window.__ModuleLoader__.load({
  id: '@okckd/tju-physics-tutor',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    function PhysicsTutorDock() {
      const dot = {
        width: 7,
        height: 7,
        borderRadius: '50%',
        background: '#0f8a7b',
        boxShadow: '0 0 0 3px rgba(15, 138, 123, 0.13)',
        flex: '0 0 auto',
      }
      const code = {
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
        fontSize: '0.95em',
        padding: '1px 5px',
        borderRadius: 5,
        background: 'color-mix(in srgb, currentColor 8%, transparent)',
      }

      return h(
        'div',
        {
          'data-plugin': 'tju-physics-tutor',
          role: 'note',
          'aria-label': '大学物理伴学已就绪。上传习题图片或笔记开始学习，也可以输入 /physics-tutor。',
          style: {
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '7px',
            margin: '8px auto 0',
            padding: '5px 11px',
            width: 'fit-content',
            maxWidth: 'calc(100% - 24px)',
            borderRadius: 999,
            border: '1px solid color-mix(in srgb, currentColor 12%, transparent)',
            background: 'color-mix(in srgb, currentColor 4%, transparent)',
            color: 'inherit',
            opacity: 0.72,
            fontSize: 12,
            lineHeight: 1.6,
            userSelect: 'none',
          },
        },
        h('span', { style: dot, 'aria-hidden': true }),
        h('span', null, '大学物理伴学'),
        h('span', { 'aria-hidden': true, style: { opacity: 0.45 } }, '·'),
        h('span', null, '上传习题图片或笔记，或输入 '),
        h('code', { style: code }, '/physics-tutor'),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.composer.dock', () =>
          ctx.slots.register(
            {
              name: 'conversation.composer.dock',
              id: 'tju-physics-tutor-tip',
              order: 5,
            },
            PhysicsTutorDock,
          ),
        )
      },
    }
  },
})
