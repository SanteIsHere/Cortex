import type { ChatMessage } from '../types/chat';
export type ChatScrollAction = { kind: 'bottom' } | { kind: 'offset'; offset: number } | null;
/** Geometry policy only. Native/browser layout still requires device verification. */
export class ChatScrollPolicy {
  private thread = ''; private last = ''; private first = ''; private height = 0; private offset = 0;
  private followBottom = false;
  private mode: 'bottom' | 'prepend' | 'idle' = 'idle';
  private prepend: { height: number; offset: number } | null = null;
  update(thread: string, messages: ChatMessage[]) {
    const latest = messages[messages.length - 1];
    const last = latest ? `${latest.id}:${latest.status ?? ''}:${latest.text}` : '';
    const first = messages[0]?.id ?? '';
    if (thread !== this.thread) {
      this.thread = thread; this.height = 0; this.offset = 0; this.prepend = null; this.followBottom = true; this.mode = 'bottom';
    } else if (this.prepend && this.mode === 'prepend' && last !== this.last && first === this.first) {
      this.prepend = null; this.mode = 'bottom';
    } else if (this.prepend) this.mode = this.first !== first || this.mode === 'prepend' ? 'prepend' : 'idle';
    else if (last !== this.last) this.mode = 'bottom';
    this.first = first; this.last = last;
  }
  beginPrepend() { this.followBottom = false; this.prepend = { height: this.height, offset: this.offset }; }
  cancelPrepend() { this.prepend = null; if (this.mode === 'prepend') this.mode = 'idle'; }
  onUserScroll() { this.cancelPrepend(); this.followBottom = false; this.mode = 'idle'; }
  onScroll(offset: number, viewportHeight?: number) {
    this.offset = Math.max(0, offset);
    if (this.prepend) this.prepend.offset = this.offset;
    if (viewportHeight !== undefined && this.mode !== 'bottom' && !this.followBottom)
      this.followBottom = !this.prepend && this.height - this.offset - viewportHeight <= 48;
  }
  onSize(height: number): ChatScrollAction {
    this.height = height;
    if (this.mode === 'prepend' && this.prepend) {
      const offset = Math.max(0, this.prepend.offset + height - this.prepend.height);
      const changed = height !== this.prepend.height;
      this.offset = offset; this.prepend = { height, offset };
      return changed ? { kind: 'offset', offset } : null;
    }
    if (this.prepend) this.prepend.height = height;
    if (height > 0 && (this.mode === 'bottom' || this.followBottom)) { this.mode = 'idle'; this.followBottom = true; return { kind: 'bottom' }; }
    return null;
  }
}
