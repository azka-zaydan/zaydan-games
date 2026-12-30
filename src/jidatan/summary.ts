import type { Settings } from '../core/settings';
import { t } from '../i18n';

/** The settings in one line: the time, the tilt, and whatever is switched away from a plain session. */
export function settingsSummary(settings: Settings): string {
  const { secondsPerCard, jeda, jawaban, named, sensitivity, sound } = settings;
  const parts = [
    secondsPerCard === null ? t('settings.seconds.none') : t('settings.seconds.value', { n: secondsPerCard }),
  ];
  if (!jeda) parts.push(t('settings.summary.noJeda'));
  if (jawaban) parts.push(t('settings.summary.jawaban'));
  if (named) parts.push(t('settings.summary.named'));
  parts.push(t('settings.summary.tilt', { level: t(`settings.sensitivity.${sensitivity}`) }));
  if (!sound) parts.push(t('settings.summary.noSound'));
  return parts.join(' · ');
}
