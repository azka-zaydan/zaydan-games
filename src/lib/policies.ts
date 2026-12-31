import type { MessageKey } from '../i18n';

interface Policy {
  key: MessageKey;
  href: string;
}

export const GIF_POLICIES: readonly Policy[] = [
  { key: 'kredit.gif.klipy', href: 'https://klipy.com/support/privacy-policy' },
  { key: 'kredit.gif.giphy', href: 'https://support.giphy.com/hc/en-us/articles/360032872931-GIPHY-Privacy-Policy' },
];

export const WIKIMEDIA_POLICY: Policy = {
  key: 'privasi.policy.wikimedia',
  href: 'https://foundation.wikimedia.org/wiki/Policy:Privacy_policy',
};

export const CLOUDFLARE_POLICY: Policy = {
  key: 'privasi.policy.cloudflare',
  href: 'https://www.cloudflare.com/privacypolicy/',
};
