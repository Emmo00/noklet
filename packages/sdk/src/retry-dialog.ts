export interface RetryDialogOptions {
  /** Called synchronously inside the user's Continue click gesture so window.open is permitted. */
  onRetry: () => Window | null;
  onCancel: () => void;
  /** Called when retry succeeds and returns an open popup window. */
  onOpened: (popup: Window) => void;
  /** Called when retry still cannot open a popup so the SDK falls back to same-tab redirect. */
  onFallbackToRedirect: () => void;
}

const DIALOG_ID = 'noklet-popup-retry-dialog';

/**
 * Renders a lightweight, framework-free Duna-styled dialog prompting the user
 * to click "Continue" when a browser popup blocker blocks `window.open`.
 */
export function showPopupRetryDialog(options: RetryDialogOptions): () => void {
  const existing = document.getElementById(DIALOG_ID);
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = DIALOG_ID;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', `${DIALOG_ID}-title`);
  overlay.style.cssText = [
    'position:fixed',
    'inset:0',
    'z-index:2147483647',
    'background:rgba(27,6,36,0.34)',
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'padding:20px',
    'font-family:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif',
  ].join(';');

  const card = document.createElement('div');
  card.style.cssText = [
    'background:#ffffff',
    'color:#1b0624',
    'border-radius:16px',
    'max-width:380px',
    'width:100%',
    'padding:24px',
    'box-shadow:0 0 0 1px rgba(0,0,0,0.06),0 18px 48px rgba(27,6,36,0.16)',
  ].join(';');

  const title = document.createElement('h2');
  title.id = `${DIALOG_ID}-title`;
  title.textContent = 'Continue to noklet';
  title.style.cssText = [
    'margin:0',
    'font-size:20px',
    'font-weight:500',
    'letter-spacing:-0.02em',
    'color:#1b0624',
  ].join(';');

  const body = document.createElement('p');
  body.textContent =
    'Your browser blocked the noklet popup window. Click Continue to open it securely.';
  body.style.cssText = [
    'margin:10px 0 20px',
    'font-size:14px',
    'line-height:1.55',
    'color:#444444',
  ].join(';');

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.style.cssText = [
    'background:transparent',
    'color:#1b0624',
    'border:1px solid #898683',
    'border-radius:999px',
    'padding:10px 18px',
    'font-size:14px',
    'font-family:inherit',
    'cursor:pointer',
  ].join(';');

  const continueBtn = document.createElement('button');
  continueBtn.type = 'button';
  continueBtn.textContent = 'Continue';
  continueBtn.style.cssText = [
    'background:#160f0c',
    'color:#ffffff',
    'border:none',
    'border-radius:999px',
    'padding:10px 20px',
    'font-size:14px',
    'font-family:inherit',
    'cursor:pointer',
  ].join(';');

  let closed = false;
  const destroy = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeyDown);
    overlay.remove();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      destroy();
      options.onCancel();
    }
  };

  cancelBtn.addEventListener('click', () => {
    destroy();
    options.onCancel();
  });

  continueBtn.addEventListener('click', () => {
    // Runs synchronously inside the user's fresh click gesture!
    const popup = options.onRetry();
    destroy();
    if (popup) {
      options.onOpened(popup);
    } else {
      options.onFallbackToRedirect();
    }
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      destroy();
      options.onCancel();
    }
  });

  actions.appendChild(cancelBtn);
  actions.appendChild(continueBtn);
  card.appendChild(title);
  card.appendChild(body);
  card.appendChild(actions);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
  document.addEventListener('keydown', onKeyDown);
  continueBtn.focus();

  return destroy;
}
