// The server's log: its stdout and stderr appended to logs/slop.log,
// rotated at maxBytes into slop.log.1 … slop.log.<keep>, with the last
// lines also kept in memory for the tray and the failure message.
import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

export class LogFile {
  readonly path: string;
  readonly maxBytes: number;
  readonly keep: number;
  readonly memoryLines: number;
  private size: number;
  private lines: string[] = [];
  private partial = '';

  constructor(path: string, maxBytes = 10 * 1024 * 1024, keep = 3, memoryLines = 200) {
    this.path = path;
    this.maxBytes = maxBytes;
    this.keep = keep;
    this.memoryLines = memoryLines;
    mkdirSync(dirname(path), { recursive: true });
    this.size = existsSync(path) ? statSync(path).size : 0;
  }

  write(chunk: string | Buffer): void {
    const text = chunk.toString();
    if (this.size + Buffer.byteLength(text) > this.maxBytes && this.size > 0) this.rotate();
    appendFileSync(this.path, text);
    this.size += Buffer.byteLength(text);
    const parts = (this.partial + text).split('\n');
    this.partial = parts.pop() ?? '';
    this.lines.push(...parts);
    if (this.lines.length > this.memoryLines) this.lines.splice(0, this.lines.length - this.memoryLines);
  }

  // note writes a line of the app's own (start, stop, exit codes).
  note(line: string): void {
    this.write(`[slop-desktop ${new Date().toISOString()}] ${line}\n`);
  }

  tail(n = 50): string[] {
    const all = this.partial ? [...this.lines, this.partial] : this.lines;
    return all.slice(-n);
  }

  private rotate(): void {
    rmSync(`${this.path}.${this.keep}`, { force: true });
    for (let i = this.keep - 1; i >= 1; i--) {
      if (existsSync(`${this.path}.${i}`)) renameSync(`${this.path}.${i}`, `${this.path}.${i + 1}`);
    }
    renameSync(this.path, `${this.path}.1`);
    this.size = 0;
  }
}
