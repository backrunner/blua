import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { translate } from './widget-messages.js';
import { avatarHint, validateAvatarInput } from './avatar-input.js';
import { frameSiteFetch } from './frame-request.js';
interface InboxReply {
  id: string;
  name: string;
  excerpt: string;
  page: string;
  url: string | null;
  read: boolean;
}
interface Profile {
  name: string;
  registered: boolean;
  notify: boolean;
  avatarKey: string | null;
}
export class BluaAccountPanel extends LitElement {
  static override properties = {
    endpoint: {},
    siteKey: { attribute: 'site-key' },
    locale: {},
    token: { attribute: false },
    firstParty: { type: Boolean, attribute: 'first-party' },
    bare: { type: Boolean },
    frameParentOrigin: { attribute: false },
    profile: { state: true },
    notice: { state: true },
    confirm: { state: true },
    inbox: { state: true },
    inboxOpen: { state: true },
    inboxBusy: { state: true },
  };
  static override styles = css`
    :host {
      display: block;
      color: inherit;
      font: inherit;
      margin-block: 0.6rem;
      --_border: var(--blua-color-border, var(--blua-auto-color-border, #d9d4cc));
      --_surface: var(--blua-color-surface, var(--blua-auto-color-surface, #fff));
      --_soft: var(--blua-color-surface-soft, var(--blua-auto-color-surface-soft, #f6f2ea));
      --_hover: var(--blua-color-surface-hover, var(--blua-auto-color-surface-hover, #f2ece4));
      --_muted: var(--blua-color-text-muted, var(--blua-auto-color-text-muted, #6b6259));
      --_subtle: var(--blua-color-text-subtle, var(--blua-auto-color-text-subtle, #7d746a));
      --_primary: var(--blua-color-primary, var(--blua-auto-color-primary, #e07081));
      --_primary-ink: var(--blua-color-primary-ink, var(--blua-auto-color-primary-ink, #fff));
      --_primary-soft: var(--blua-color-primary-soft, var(--blua-auto-color-primary-soft, #fbeaec));
      --_accent: var(--blua-color-accent, var(--blua-auto-color-accent, #c04f63));
      --_danger: var(--blua-color-danger, var(--blua-auto-color-danger, #c0392b));
      --_danger-soft: var(--blua-color-danger-soft, var(--blua-auto-color-danger-soft, #fbeae8));
      --_focus: var(--blua-color-focus, var(--blua-auto-color-focus, #e07081));
      --_radius: var(--blua-radius-control, var(--blua-auto-radius-control, 12px));
      --_radius-card: var(--blua-radius-card, var(--blua-auto-radius-card, 18px));
    }
    :host([hidden]) {
      display: none;
    }
    *,
    *::before,
    *::after {
      box-sizing: border-box;
    }
    .card {
      padding: 16px;
      border: 1px solid var(--_border);
      border-radius: var(--_radius-card);
      background: var(--_surface);
      box-shadow: var(--blua-shadow-control, var(--blua-auto-shadow-control, none));
    }
    summary {
      cursor: pointer;
      font-weight: 750;
    }
    summary::marker {
      color: var(--_subtle);
    }
    h3,
    h4 {
      margin: 0;
      font-size: 14px;
      font-weight: 750;
      line-height: 1.3;
    }
    h4 {
      color: var(--_muted);
      font-size: 12px;
    }
    p {
      margin: 0;
    }
    .intro {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px 14px;
      color: var(--_muted);
      font-size: 13px;
    }
    .body {
      display: grid;
      gap: 16px;
      margin-block-start: 12px;
    }
    .group {
      display: grid;
      gap: 10px;
      padding-block-start: 14px;
      border-block-start: 1px solid var(--_border);
    }
    form {
      display: grid;
      gap: 12px;
    }
    .identity {
      display: flex;
      align-items: flex-end;
      gap: 12px;
    }
    .identity label {
      flex: 1 1 auto;
    }
    label {
      display: grid;
      gap: 5px;
      color: var(--_muted);
      font-size: 12px;
      font-weight: 700;
    }
    label.check {
      display: flex;
      align-items: center;
      gap: 9px;
      color: inherit;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    input,
    button {
      max-width: 100%;
      color: inherit;
      font: inherit;
    }
    input:not([type='checkbox']):not([type='file']) {
      width: 100%;
      min-height: 42px;
      padding: 0 12px;
      border: 1px solid var(--_border);
      border-radius: var(--_radius);
      background: var(--_surface);
      color: var(--blua-color-text, var(--blua-auto-color-text, inherit));
      font-size: 14px;
      font-weight: 500;
    }
    input[type='checkbox'] {
      width: 18px;
      height: 18px;
      margin: 0;
      accent-color: var(--_primary);
    }
    input[type='file'] {
      font-size: 12px;
      font-weight: 500;
      color: var(--_muted);
    }
    input[type='file']::file-selector-button {
      min-height: 36px;
      margin-inline-end: 10px;
      padding: 0 12px;
      border: 1px solid var(--_border);
      border-radius: 10px;
      background: var(--_surface);
      color: inherit;
      cursor: pointer;
      font: inherit;
      font-weight: 700;
    }
    small {
      color: var(--_subtle);
      font-size: 11px;
    }
    button {
      display: inline-flex;
      min-height: 40px;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 0 14px;
      border: 1px solid var(--_border);
      border-radius: var(--_radius);
      background: transparent;
      color: var(--blua-color-text, var(--blua-auto-color-text, inherit));
      cursor: pointer;
      font-size: 13px;
      font-weight: 700;
    }
    button:hover:not(:disabled) {
      background: var(--_hover);
    }
    button:disabled {
      cursor: default;
      opacity: 0.55;
    }
    button.primary {
      border-color: transparent;
      background: var(--_primary);
      color: var(--_primary-ink);
    }
    button.primary:hover:not(:disabled) {
      background: var(
        --blua-color-primary-hover,
        var(--blua-auto-color-primary-hover, var(--_primary))
      );
    }
    button.danger {
      color: var(--_danger);
    }
    button.danger:hover:not(:disabled) {
      background: var(--_danger-soft);
    }
    button.link {
      min-height: 32px;
      padding: 0 8px;
      border: 0;
      color: var(--_accent);
      font-size: 12px;
    }
    button:focus-visible,
    input:focus-visible,
    summary:focus-visible,
    a:focus-visible {
      outline: 2px solid var(--_focus);
      outline-offset: 2px;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .actions.spaced {
      margin-block-start: 8px;
    }
    .confirm {
      display: grid;
      gap: 10px;
      padding: 12px;
      border-radius: var(--_radius);
      background: var(--_danger-soft);
      color: var(--_danger);
      font-size: 13px;
      font-weight: 650;
    }
    .inbox {
      display: grid;
      gap: 8px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .inbox li {
      display: grid;
      gap: 4px;
      padding: 10px 12px;
      border: 1px solid var(--_border);
      border-radius: var(--_radius);
      background: var(--_soft);
      font-size: 13px;
    }
    .inbox li.unread {
      border-color: color-mix(in oklch, var(--_primary) 40%, var(--_border));
      background: var(--_primary-soft);
    }
    .inbox .meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 8px;
      color: var(--_muted);
      font-size: 12px;
    }
    .inbox .meta strong {
      color: var(--blua-color-text, var(--blua-auto-color-text, inherit));
    }
    .inbox .meta span:last-child,
    .inbox .meta button {
      margin-inline-start: auto;
    }
    .inbox a {
      color: var(--_accent);
    }
    .muted {
      color: var(--_muted);
      font-size: 13px;
    }
    .notice {
      color: var(--_muted);
      font-size: 12px;
      font-weight: 650;
    }
    .notice:empty {
      display: none;
    }
    img {
      flex: 0 0 auto;
      object-fit: cover;
      border: 1px solid var(--_border);
      border-radius: var(--blua-radius-avatar, var(--blua-auto-radius-avatar, 14px));
    }
  `;
  declare endpoint: string;
  declare siteKey: string;
  declare locale: string;
  declare token: string;
  declare firstParty: boolean;
  /** Render the panel without its own disclosure summary (the host toggles it). */
  declare bare: boolean;
  declare frameParentOrigin: string;
  declare private profile: Profile | null;
  declare private notice: string;
  declare private confirm: boolean;
  private popup: Window | null = null;
  private requestId = 0;
  private inboxRequest = 0;
  declare private inbox: { items: InboxReply[]; nextCursor: string | null } | null;
  declare private inboxOpen: boolean;
  declare private inboxBusy: boolean;
  constructor() {
    super();
    this.inbox = null;
    this.inboxOpen = this.inboxBusy = false;
    this.endpoint = '';
    this.siteKey = '';
    this.locale = 'en';
    this.token = '';
    this.firstParty = false;
    this.bare = false;
    this.frameParentOrigin = '';
    this.profile = null;
    this.notice = '';
    this.confirm = false;
  }
  private t(key: string) {
    return translate(this.locale, key);
  }
  private get base() {
    return (
      this.endpoint.replace(/\/+$/, '') +
      '/v1/sites/' +
      encodeURIComponent(this.siteKey) +
      '/account'
    );
  }
  private endpointUrl(path = '') {
    const base = typeof location === 'undefined' ? 'http://localhost' : location.origin;
    const resolved = new URL(this.endpoint || base, base);
    return path ? new URL(path, resolved.origin) : resolved;
  }
  private safeHttpUrl(value: string | null): string | null {
    if (!value) return null;
    const parsed = URL.parse(value);
    if (
      !parsed ||
      parsed.username ||
      parsed.password ||
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
    )
      return null;
    return value;
  }
  private async request(path = '', init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    if (init.method && init.method !== 'GET' && !headers.has('Content-Type'))
      headers.set('Content-Type', 'application/json');
    if (this.token) headers.set('Blua-Guest-Token', this.token);
    const options: RequestInit = {
      ...init,
      headers,
      credentials: this.firstParty ? 'same-origin' : 'omit',
    };
    const response = this.frameParentOrigin
      ? await frameSiteFetch(this.frameParentOrigin, this.base + path, options)
      : await fetch(this.base + path, options);
    if (!response.ok) throw new Error('Account request failed');
    return response;
  }
  override connectedCallback() {
    super.connectedCallback();
    window.addEventListener('message', this.receive);
  }
  override disconnectedCallback() {
    window.removeEventListener('message', this.receive);
    this.popup = null;
    this.inboxRequest++;
    super.disconnectedCallback();
  }
  protected override updated(changed: PropertyValues<this>) {
    if (
      changed.has('endpoint') ||
      changed.has('siteKey') ||
      changed.has('frameParentOrigin') ||
      changed.has('token') ||
      changed.has('firstParty')
    ) {
      this.requestId++;
      this.profile = null;
      this.confirm = false;
      this.notice = '';
      this.popup = null;
      this.inboxRequest++;
      this.inbox = null;
      this.inboxOpen = this.inboxBusy = false;
      if (this.token || this.firstParty) void this.load();
    }
  }
  private async load() {
    const id = ++this.requestId;
    try {
      const profile = (await (await this.request()).json()) as Profile;
      if (id === this.requestId) this.profile = profile;
    } catch {
      if (id === this.requestId) this.profile = null;
    }
  }
  private signIn = () => {
    const url = this.endpointUrl('/account');
    url.search = new URLSearchParams({
      site: this.siteKey,
      origin: this.frameParentOrigin || location.origin,
      ...(this.frameParentOrigin ? { frame: '1' } : {}),
      lang: this.locale,
    }).toString();
    this.popup = window.open(url, '_blank', 'popup,width=480,height=660');
    if (!this.popup) this.notice = 'Request failed';
  };
  private receive = (e: MessageEvent<unknown>) => {
    if (!this.popup || e.source !== this.popup || e.origin !== this.endpointUrl().origin) return;
    const data = e.data as Partial<{
      type: string;
      token: string;
      name: string;
      siteKey: string;
    }> | null;
    if (
      data?.type !== 'blua:connected' ||
      data.siteKey !== this.siteKey ||
      typeof data.token !== 'string' ||
      typeof data.name !== 'string'
    )
      return;
    this.popup = null;
    this.identity(data.token, data.name);
  };
  private identity(token: string, name: string) {
    this.dispatchEvent(new CustomEvent('blua:identity', { detail: { token, name } }));
  }
  private async action(fn: () => Promise<void>) {
    this.notice = '';
    try {
      await fn();
    } catch {
      this.notice = 'Request failed';
    }
  }
  private save = (e: SubmitEvent) => {
    e.preventDefault();
    const element = e.currentTarget as HTMLFormElement;
    const form = new FormData(element);
    const context = this.requestId;
    void this.action(async () => {
      const file = form.get('avatar');
      const input = element.elements.namedItem('avatar') as HTMLInputElement;
      if (!(await validateAvatarInput(input, this.t(avatarHint)))) {
        this.notice = avatarHint;
        input.reportValidity();
        return;
      }
      if (this.requestId !== context) return;
      let avatarUpdated = false;
      if (file instanceof File && file.size) {
        await this.request('/avatar', {
          method: 'PUT',
          headers: { 'Content-Type': 'image/png' },
          body: file,
        });
        input.value = '';
        avatarUpdated = true;
      }
      if (this.requestId !== context) return;
      const field = form.get('name');
      if (typeof field !== 'string') throw new Error('Missing name');
      const name = field.trim();
      try {
        await this.request('', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, notify: form.has('notify') }),
        });
      } catch (error) {
        if (avatarUpdated && this.requestId === context) await this.load();
        throw error;
      }
      if (this.requestId !== context) return;
      if (this.token) this.identity(this.token, name);
      await this.load();
      this.notice = 'Saved';
    });
  };
  private download = () =>
    void this.action(async () => {
      const blob = await (await this.request('/export')).blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'blua-profile.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  private erase = () =>
    void this.action(async () => {
      const context = this.requestId;
      await this.request('/erasure', { method: 'POST' });
      if (context !== this.requestId) return;
      this.confirm = false;
      this.notice = 'Deletion requested';
    });
  private signOut = () =>
    void this.action(async () => {
      const context = this.requestId;
      await this.request('/session', { method: 'DELETE' });
      if (context === this.requestId) this.identity('', '');
    });
  private async loadReplies(more = false) {
    const id = ++this.inboxRequest;
    const previous = more ? this.inbox : null;
    this.inboxBusy = true;
    try {
      const suffix = previous?.nextCursor
        ? '?cursor=' + encodeURIComponent(previous.nextCursor)
        : '';
      const result = (await (await this.request('/replies' + suffix)).json()) as {
        items: InboxReply[];
        nextCursor: string | null;
      };
      if (id === this.inboxRequest)
        this.inbox = {
          items: [...(previous?.items ?? []), ...result.items],
          nextCursor: result.nextCursor,
        };
    } catch {
      if (id === this.inboxRequest) this.notice = 'Request failed';
    } finally {
      if (id === this.inboxRequest) this.inboxBusy = false;
    }
  }
  private async markRead(id: string) {
    const context = this.requestId;
    await this.request('/replies/' + encodeURIComponent(id) + '/read', { method: 'PUT' });
    if (context === this.requestId && this.inbox)
      this.inbox = {
        ...this.inbox,
        items: this.inbox.items.map((row) => (row.id === id ? { ...row, read: true } : row)),
      };
  }
  private renderInbox() {
    return html`<div class="group">
      <div class="intro">
        <h4>${this.t('Replies to me')}</h4>
        <button
          type="button"
          class="link"
          aria-expanded=${String(this.inboxOpen)}
          aria-controls="blua-inbox"
          @click=${() => {
            this.inboxOpen = !this.inboxOpen;
            if (this.inboxOpen) void this.loadReplies();
          }}
        >
          ${this.inboxOpen ? this.t('Hide') : this.t('Show')}
        </button>
      </div>
      ${
        this.inboxOpen
          ? html`<section
              id="blua-inbox"
              aria-label=${this.t('Replies to me')}
              aria-busy=${String(this.inboxBusy)}
            >
              ${
                this.inbox?.items.length
                  ? html`<ul class="inbox">
                      ${this.inbox.items.map((row) => {
                        const safeUrl = this.safeHttpUrl(row.url);
                        return html`<li class=${row.read ? '' : 'unread'}>
                          <span class="meta">
                            <strong>${row.name}</strong>
                            ${safeUrl ? html`<a href=${safeUrl} target="_blank" rel="noopener noreferrer">${row.page}</a>` : html`<span>${row.page}</span>`}
                            ${row.read ? html`<span>${this.t('Read')}</span>` : html`<button type="button" class="link" @click=${() => void this.action(() => this.markRead(row.id))}>${this.t('Mark as read')}</button>`}
                          </span>
                          <p>${row.excerpt}</p>
                        </li>`;
                      })}
                    </ul>`
                  : nothing
              }
              ${this.inbox && !this.inbox.items.length ? html`<p class="muted">${this.t('No replies yet.')}</p>` : nothing}
              ${this.inbox === null && this.inboxBusy ? html`<p class="muted">${this.t('Loading…')}</p>` : nothing}
              <div class="actions spaced">
                ${this.inbox?.nextCursor ? html`<button type="button" ?disabled=${this.inboxBusy} @click=${() => void this.loadReplies(true)}>${this.t('More replies')}</button>` : nothing}
                <button
                  type="button"
                  ?disabled=${this.inboxBusy}
                  @click=${() => void this.loadReplies()}
                >
                  ${this.t('Refresh replies')}
                </button>
              </div>
            </section>`
          : nothing
      }
    </div>`;
  }
  private renderProfile(profile: Profile) {
    return html`
      <form @submit=${this.save}>
        <div class="identity">
          ${profile.avatarKey ? html`<img alt="" loading="lazy" decoding="async" width="42" height="42" src=${this.endpoint.replace(/\/+$/, '') + '/v1/avatars/' + encodeURIComponent(profile.avatarKey)} />` : nothing}
          <label
            >${this.t('Display name')}<input
              name="name"
              autocomplete="nickname"
              required
              maxlength="80"
              .value=${profile.name}
          /></label>
        </div>
        <label
          >${this.t('Avatar')}<input
            type="file"
            name="avatar"
            accept="image/png"
            aria-describedby="avatar-hint"
            @change=${async (e: Event) => {
              this.notice = (await validateAvatarInput(
                e.currentTarget as HTMLInputElement,
                this.t(avatarHint),
              ))
                ? ''
                : avatarHint;
            }}
          /><small id="avatar-hint">${this.t(avatarHint)}</small></label
        >
        ${profile.registered ? html`<label class="check"><input name="notify" type="checkbox" .checked=${profile.notify} />${this.t('Notify me about replies')}</label>` : nothing}
        <div class="actions">
          <button class="primary">${this.t('Save')}</button>
          ${
            profile.avatarKey
              ? html`<button
                  type="button"
                  @click=${() =>
                    void this.action(async () => {
                      const context = this.requestId;
                      await this.request('/avatar', { method: 'DELETE' });
                      if (context !== this.requestId) return;
                      await this.load();
                      if (context === this.requestId && this.token && this.profile)
                        this.identity(this.token, this.profile.name);
                    })}
                >
                  ${this.t('Remove avatar')}
                </button>`
              : nothing
          }
        </div>
      </form>
      ${this.renderInbox()}
      <div class="group">
        <h4>${this.t('Your data')}</h4>
        <div class="actions">
          <button type="button" @click=${this.download}>${this.t('Download my data')}</button>
          <button
            type="button"
            class="danger"
            aria-expanded=${String(this.confirm)}
            @click=${this.toggleConfirm}
          >
            ${this.t('Request data deletion')}
          </button>
          ${this.firstParty ? nothing : html`<button type="button" @click=${this.signOut}>${this.t('Sign out')}</button>`}
        </div>
        ${this.confirm ? this.renderConfirmation() : nothing}
      </div>
    `;
  }
  private toggleConfirm = () => {
    this.confirm = !this.confirm;
  };
  private renderConfirmation() {
    return html`<div class="confirm" role="group" aria-label=${this.t('Request data deletion')}>
      <p>${this.t('Request deletion for this site?')}</p>
      <div class="actions">
        <button type="button" class="danger" @click=${this.erase}>
          ${this.t('Request data deletion')}
        </button>
        <button type="button" @click=${this.toggleConfirm}>${this.t('Cancel')}</button>
      </div>
    </div>`;
  }
  private renderBody() {
    const signIn = !this.firstParty && !this.profile?.registered;
    return html`<div class="body">
      ${
        this.profile
          ? signIn
            ? html`<div class="intro">
                <span>${this.t('Sign in to sync your profile across devices.')}</span>
                <button type="button" class="primary" @click=${this.signIn}>
                  ${this.t('Sign in')}
                </button>
              </div>`
            : nothing
          : html`<div class="intro">
              <span>${this.t('Sign in or post once to manage your profile.')}</span>
              ${signIn ? html`<button type="button" class="primary" @click=${this.signIn}>${this.t('Sign in')}</button>` : nothing}
            </div>`
      }
      ${this.profile ? this.renderProfile(this.profile) : nothing}
      <p class="notice" role="status">${this.t(this.notice)}</p>
    </div>`;
  }
  protected override render() {
    if (this.bare)
      return html`<section class="card" part="panel" aria-label=${this.t('Account settings')}>
        <h3>${this.t('Account settings')}</h3>
        ${this.renderBody()}
      </section>`;
    return html`<details class="card" part="panel" ?open=${this.firstParty}>
      <summary>${this.t('Account settings')}</summary>
      ${this.renderBody()}
    </details>`;
  }
}
if (!customElements.get('blua-account-panel'))
  customElements.define('blua-account-panel', BluaAccountPanel);
