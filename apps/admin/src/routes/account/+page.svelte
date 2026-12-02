<script lang="ts">
  import { resolve } from '$app/paths';
  import { onMount } from 'svelte';
  import {
    avatarHint,
    avatarToneForName,
    initialsForName,
    translate,
    validateAvatarInput,
  } from '@blua/embed';
  import {
    ArrowRight,
    CircleAlert,
    Download,
    Link2,
    LogOut,
    ShieldCheck,
    Trash2,
    UserRound,
  } from 'lucide-svelte';
  import { api } from '#lib/http.js';
  import Toast from '#lib/Toast.svelte';
  import { Field, FileInput, Input } from '#lib/forms/index.js';
  import type { PageData } from './$types';
  let { data }: { data: PageData } = $props();
  const t = (key: string, params: Record<string, string> = {}) =>
    translate(data.locale, key, params);
  let notice = $state<Toast>();
  let ready = $state(false);
  let confirm = $state(false),
    busy = $state(false),
    submitting = $state(false);
  // Only render the Turnstile widget after repeated failed sign-ins.
  const challenge = $derived(
    !data.user && data.signin === 'challenge' && data.challengeSiteKey
      ? data.challengeSiteKey
      : null,
  );
  async function action(fn: () => Promise<void>) {
    if (busy) return;
    busy = true;
    try {
      await fn();
    } catch {
      notice?.show(t('Request failed'), 'error');
    } finally {
      busy = false;
    }
  }
  function saveDefaults(e: SubmitEvent) {
    e.preventDefault();
    const element = e.currentTarget as HTMLFormElement;
    const form = new FormData(element);
    void action(async () => {
      const avatar = form.get('avatar');
      const input = element.elements.namedItem('avatar') as HTMLInputElement;
      if (!(await validateAvatarInput(input, t(avatarHint)))) {
        notice?.show(t(avatarHint), 'error');
        input.reportValidity();
        return;
      }
      if (avatar instanceof File && avatar.size)
        await api('/v1/me/avatar', 'PUT', new Blob([avatar], { type: 'image/png' }));
      await api('/v1/me/profile', 'PATCH', { name: form.get('name') });
      location.reload();
    });
  }
  function github() {
    const child = connecting
      ? window.open('about:blank', 'blua_github_oauth', 'popup,width=520,height=680')
      : null;
    void action(async () => {
      try {
        const callback = new URL(location.href);
        if (child) callback.searchParams.set('oauth_relay', '1');
        const r = await api<{ url: string }>('/api/auth/sign-in/social', 'POST', {
          provider: 'github',
          callbackURL: callback.href,
        });
        if (child && !child.closed) {
          child.location.assign(r.url);
          return;
        }
        location.assign(r.url);
      } catch (err) {
        child?.close();
        throw err;
      }
    });
  }
  function connect() {
    void action(async () => {
      const r = await api<{ token: string; name: string }>('/v1/me/connect', 'POST', {
        origin: data.origin,
        siteKey: data.siteKey,
      });
      if (!window.opener) throw new Error('Missing opener');
      (window.opener as Window).postMessage(
        { ...r, type: 'blua:connected', siteKey: data.siteKey },
        data.frame ? location.origin : data.origin,
      );
      window.close();
    });
  }
  onMount(() => {
    ready = true;
    if (data.oauthRelay && data.user) {
      if (typeof BroadcastChannel !== 'undefined') {
        const relay = new BroadcastChannel('blua:oauth');
        relay.postMessage({ type: 'blua:oauth-complete' });
        relay.close();
      }
      window.close();
      return;
    }
    const oauthChannel =
      connecting && !data.user && typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel('blua:oauth')
        : null;
    oauthChannel?.addEventListener('message', (event: MessageEvent<{ type?: string }>) => {
      if (event.data?.type === 'blua:oauth-complete') location.reload();
    });
    void import('@blua/embed/account-panel');
    if (challenge && !document.querySelector('script[data-blua-turnstile]')) {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
      script.async = true;
      script.dataset.bluaTurnstile = '';
      document.head.append(script);
    }
    return () => oauthChannel?.close();
  });
  const connecting = $derived(Boolean(data.siteKey && data.origin));
  const originHost = $derived.by(() => {
    try {
      return new URL(data.origin).host;
    } catch {
      return data.origin;
    }
  });
</script>

<svelte:head><title>{t(data.user ? 'Account settings' : 'Sign in')} | Blua</title></svelte:head>
<svelte:window onpageshow={() => (submitting = false)} />

{#if !data.user}
  <form
    class="card auth-card"
    method="POST"
    action={resolve('/account/login')}
    onsubmit={() => (submitting = true)}
  >
    <input type="hidden" name="site" value={data.siteKey} />
    <input type="hidden" name="origin" value={data.origin} />
    {#if data.frame}<input type="hidden" name="frame" value="1" />{/if}
    <input type="hidden" name="lang" value={data.locale} />
    <div class="auth-intro">
      <span class="card-icon" aria-hidden="true"><UserRound size={20} /></span>
      <h1>{t('Sign in')}</h1>
      <p class="muted">
        {connecting
          ? t('Sign in to use your profile on {name}.', { name: originHost })
          : t('Provisioned accounts can sign in with a password.')}
      </p>
    </div>
    {#if data.signin}<p class="alert" role="alert">
        <CircleAlert size={18} aria-hidden="true" />
        <span
          >{data.signin === 'throttled'
            ? data.retryMinutes
              ? t('Too many sign-in attempts. Try again in {n} min.', {
                  n: String(data.retryMinutes),
                })
              : t('Too many sign-in attempts. Wait a moment and try again.')
            : data.signin === 'challenge'
              ? t('Please complete the security check, then sign in again.')
              : t('Sign-in failed. Check your credentials or try again later.')}</span
        >
      </p>{/if}
    <Field label={t('Email')}>
      <Input name="email" type="email" autocomplete="username" required />
    </Field>
    <Field label={t('Password')}>
      <Input name="password" type="password" autocomplete="current-password" required />
    </Field>
    {#if challenge}
      <div
        class="cf-turnstile challenge"
        data-sitekey={challenge}
        data-action="login"
        data-theme="auto"
        aria-label={t('Security check')}
      ></div>
    {/if}
    <button class="btn btn-primary wide" disabled={busy || submitting}
      >{submitting ? t('Signing in…') : t('Sign in')}</button
    >
    {#if data.github}
      <div class="or" aria-hidden="true"><span>{t('or')}</span></div>
      <button class="btn wide" type="button" disabled={busy} onclick={github}
        >{t('Continue with GitHub')}</button
      >
    {/if}
  </form>
{:else if connecting}
  <section class="card auth-card" aria-labelledby="connect-heading">
    <div class="auth-intro">
      <span class="card-icon mint" aria-hidden="true"><Link2 size={20} /></span>
      <h1 id="connect-heading">{t('Connect to {name}', { name: originHost })}</h1>
      <p class="muted">
        {t('{name} will be able to post with your profile on this site.', {
          name: originHost,
        })}
      </p>
    </div>
    <div class="identity">
      {#if data.user.hasAvatar}<img
          class="avatar"
          alt=""
          width="40"
          height="40"
          src={resolve('/v1/[...path]', { path: 'me/avatar' })}
        />{:else}<span class="avatar {avatarToneForName(data.user.name)}" aria-hidden="true"
          >{initialsForName(data.user.name)}</span
        >{/if}
      <div>
        <strong>{data.user.name}</strong>
        <small>{data.user.email}</small>
      </div>
    </div>
    <div class="stack-sm">
      <button class="btn btn-primary wide" disabled={busy || !ready} onclick={connect}
        ><ShieldCheck size={16} aria-hidden="true" />{t('Allow this site')}</button
      >
      <button class="btn btn-ghost wide" type="button" onclick={() => window.close()}
        >{t('Cancel')}</button
      >
    </div>
  </section>
{:else}
  <div class="page account" class:standalone={!data.user.admin}>
    <header class="page-header">
      <div>
        <div class="eyebrow">{t('Account')}</div>
        <h1>{t('Account settings')}</h1>
        <p class="page-subtitle">{data.user.email}</p>
      </div>
      <div class="header-actions">
        {#if data.user.admin}<a class="btn btn-primary" href={resolve('/')}
            >{t('Open admin')} <ArrowRight size={16} aria-hidden="true" /></a
          >{/if}
        <button
          class="btn"
          disabled={busy}
          onclick={() =>
            void action(async () => {
              await api('/api/auth/sign-out', 'POST', {});
              location.reload();
            })}><LogOut size={16} aria-hidden="true" />{t('Sign out')}</button
        >
      </div>
    </header>

    <section class="card" aria-labelledby="profile-heading">
      <div class="card-header">
        <div>
          <h2 id="profile-heading">{t('Profile for new sites')}</h2>
          <p>{t('Used the first time you comment on a site. Each site can differ.')}</p>
        </div>
      </div>
      <form class="profile" method="POST" onsubmit={saveDefaults}>
        {#if data.user.hasAvatar}<img
            class="avatar big"
            alt=""
            width="64"
            height="64"
            src={resolve('/v1/[...path]', { path: 'me/avatar' })}
          />{:else}<span class="avatar big {avatarToneForName(data.user.name)}" aria-hidden="true"
            >{initialsForName(data.user.name)}</span
          >{/if}
        <div class="form-grid">
          <Field label={t('Display name')}>
            <Input
              name="name"
              required
              maxlength={80}
              autocomplete="nickname"
              value={data.user.name}
            />
          </Field>
          <Field label={t('Avatar')} hint={t(avatarHint)}>
            <FileInput
              name="avatar"
              accept="image/png"
              onchange={async (e) => {
                if (!(await validateAvatarInput(e.currentTarget, t(avatarHint))))
                  notice?.show(t(avatarHint), 'error');
              }}
            />
          </Field>
        </div>
        <div class="row row-end span">
          {#if data.user.hasAvatar}<button
              class="btn btn-ghost danger"
              type="button"
              disabled={busy}
              onclick={() =>
                void action(async () => {
                  await api('/v1/me/avatar', 'DELETE');
                  location.reload();
                })}>{t('Remove avatar')}</button
            >{/if}
          <button class="btn btn-primary" disabled={busy || !ready}>{t('Save')}</button>
        </div>
      </form>
    </section>

    {#if data.sites.length}
      <section class="card" aria-labelledby="sites-heading">
        <div class="card-header">
          <div>
            <h2 id="sites-heading">{t('Site profiles')}</h2>
            <p>{t('Your name, avatar and reply notifications on each site.')}</p>
          </div>
        </div>
        <div class="stack">
          {#each data.sites as key (key)}
            <div class="site-profile">
              <h3><code translate="no">{key}</code></h3>
              <blua-account-panel
                first-party
                endpoint={data.publicOrigin}
                site-key={key}
                locale={data.locale}
              ></blua-account-panel>
            </div>
          {/each}
        </div>
      </section>
    {/if}

    <section class="card" aria-labelledby="data-heading">
      <div class="card-header">
        <div>
          <h2 id="data-heading">{t('Data & privacy')}</h2>
          <p>{t('Download everything Blua stores about you, or ask for it to be deleted.')}</p>
        </div>
      </div>
      <div class="row">
        <a
          class="btn"
          href={resolve('/v1/[...path]', { path: 'me/export' })}
          download="blua-account.json"
          ><Download size={16} aria-hidden="true" />{t('Download my data')}</a
        >
        {#if !confirm}<button class="btn btn-ghost danger" onclick={() => (confirm = true)}
            ><Trash2 size={16} aria-hidden="true" />{t('Request data deletion')}</button
          >{/if}
      </div>
      {#if confirm}
        <div class="confirm" role="group" aria-labelledby="confirm-text">
          <p id="confirm-text">{t('Request deletion across all sites?')}</p>
          <div class="row">
            <button
              class="btn btn-danger"
              disabled={busy}
              onclick={() =>
                void action(async () => {
                  await api('/v1/me/erasure', 'POST');
                  confirm = false;
                  notice?.show(t('Deletion requested'));
                })}>{t('Request data deletion')}</button
            ><button class="btn btn-ghost" onclick={() => (confirm = false)}>{t('Cancel')}</button>
          </div>
        </div>
      {/if}
    </section>
  </div>
{/if}
<Toast bind:this={notice} duration={6000} />

<style>
  .challenge {
    display: flex;
    min-height: 65px;
    justify-content: center;
  }

  .auth-card {
    display: grid;
    width: min(100%, 420px);
    gap: 16px;
    padding: 30px;
  }

  .auth-intro {
    display: grid;
    justify-items: center;
    gap: 8px;
    margin-block-end: 4px;
    text-align: center;
  }

  .auth-intro .card-icon {
    width: 48px;
    height: 48px;
    margin-block-end: 4px;
    border-radius: 15px;
  }

  .auth-intro h1 {
    font-size: 24px;
    overflow-wrap: anywhere;
  }

  .auth-intro p {
    font-size: 14px;
  }

  .wide {
    width: 100%;
    min-height: 44px;
  }

  .or {
    display: flex;
    align-items: center;
    gap: 12px;
    color: var(--ink-subtle);
    font-size: 12px;
  }

  .or::before,
  .or::after {
    height: 1px;
    flex: 1;
    background: var(--line);
    content: '';
  }

  .identity {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px;
    border: 1px solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface-muted);
  }

  .identity strong,
  .identity small {
    display: block;
    overflow-wrap: anywhere;
  }

  .identity small {
    color: var(--ink-muted);
    font-size: 12px;
  }

  .account {
    max-width: 820px;
  }

  .account.standalone {
    width: min(100%, 820px);
  }

  .profile {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: start;
    gap: 18px 20px;
  }

  .profile .span {
    grid-column: 1 / -1;
  }

  .avatar.big {
    width: 64px;
    height: 64px;
    border-radius: 18px;
    font-size: 18px;
  }

  .site-profile h3 {
    margin: 0 0 6px;
    font-size: 13px;
  }

  .site-profile + .site-profile {
    padding-block-start: 16px;
    border-block-start: 1px solid var(--line);
  }

  .confirm {
    display: grid;
    gap: 12px;
    margin-block-start: 14px;
    padding: 14px;
    border: 1px solid color-mix(in oklch, var(--danger) 25%, var(--line));
    border-radius: var(--radius-control);
    background: var(--danger-soft);
  }

  .confirm p {
    color: var(--danger);
    font-weight: 700;
  }

  @media (max-width: 36rem) {
    .auth-card {
      padding: 22px;
    }

    .profile {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
