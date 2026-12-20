import { useLang } from '../i18n.jsx'

/** Marker states: colour + shape + the free-bed number on the marker itself. */
export function MapLegend() {
  const { t } = useLang()
  return (
    <div className="legend" aria-label="Map legend">
      <span><i style={{ background: 'var(--m-ok)' }} />{t('legendFree')}</span>
      <span><i style={{ background: 'var(--m-few)' }} />{t('legendFew')}</span>
      <span><i style={{ background: 'var(--m-full)' }} />{t('legendFull')}</span>
      <span><i className="unk" />{t('legendUnknown')}</span>
    </div>
  )
}
