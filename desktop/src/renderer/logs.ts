// The log window: the end of logs/slop.log, refreshed every second.
import { desktop } from './api.ts';

const pre = document.getElementById('log') as HTMLPreElement;
const follow = document.getElementById('follow') as HTMLInputElement;

async function refresh(): Promise<void> {
  const text = await desktop.readLog();
  if (text !== pre.textContent) {
    pre.textContent = text;
    if (follow.checked) pre.scrollTop = pre.scrollHeight;
  }
}

void desktop.state().then((s) => {
  (document.getElementById('where') as HTMLElement).textContent = s.paths.log;
});
void refresh();
setInterval(() => void refresh(), 1000);
