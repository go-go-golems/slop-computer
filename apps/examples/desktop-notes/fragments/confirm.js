// A fragment: .confirm(message) on menu items asks before the click runs.
export const confirm = (d) =>
  d.fragment('confirm', {
    appliesTo: ['item'],
    methods: {
      confirm(node, message) {
        return node.wrap('click', (next) => async (ev, rt) =>
          (await rt.confirm(message)) ? next(ev, rt) : undefined);
      },
    },
  });
