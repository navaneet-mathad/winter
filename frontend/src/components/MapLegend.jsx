import { useLang } from '../i18n.jsx'

export function MapLegend() {
  const { t } = useLang()
  return (
    <div className="legend" aria-label="Map legend">
      <span><i style={{ background: '#15803d', borderRadius: '50%' }} />{t('legendFree')}</span>
      <span><i style={{ background: '#c2700a', borderRadius: '50%' }} />{t('legendFew')}</span>
      <span><i style={{ background: '#b91c1c', borderRadius: '50%' }} />{t('legendFull')}</span>
      <span><i style={{ background: '#64748b', borderRadius: '50%' }} />{t('legendUnknown')}</span>
    </div>
  )
}
