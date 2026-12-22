export function loadCaptcha(container, sitekey) {
  const script = document.createElement('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.async = true;
  return new Promise((resolve, reject) => {
    script.addEventListener('error', () => reject(new Error('Could not load the verification challenge. Reload and try again.')));
    script.addEventListener('load', () => {
      if (!window.turnstile) {
        reject(new Error('Verification is unavailable. Reload and try again.'));
        return;
      }
      window.turnstile.ready(() => {
        try {
          const widget = window.turnstile.render(container, { sitekey });
          resolve({
            token: () => window.turnstile.getResponse(widget),
            reset: () => window.turnstile.reset(widget)
          });
        } catch (error) {
          reject(error);
        }
      });
    });
    document.head.append(script);
  });
}
