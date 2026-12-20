import { useLang } from '../i18n.jsx'
import { IconShield } from './icons.jsx'

/** Where a shelter's listing comes from: an official public dataset, or a government admin's check. */
export function VerifiedTag({ s }) {
  const { t } = useLang()
  if (s.isDemo) return <span className="vtag demo">{t('demoTag')} · {t('demoNotReal')}</span>
  if (s.sourceName === 'DUSIB') return <span className="vtag"><IconShield />{t('verifiedDusib')}</span>
  if (s.sourceName) return <span className="vtag"><IconShield />{t('verifiedAdmin')}</span>
  return null
}
