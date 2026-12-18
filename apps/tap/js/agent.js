/* Tap's dashboard agent: filled in the next step. */
(function () {
  'use strict';
  const A = window.TapApp;
  if (!A) return;
  A.panes.agent = function (pane) { pane.append(window.TapRender.h('div', { class: 'muted', text: 'The agent arrives in the next step.' })); };
})();
