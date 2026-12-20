export const home = import.meta.env.BASE_URL;
declare const __AGORA_VERSION__: string;
export const agoraVersion = __AGORA_VERSION__;

export function BrandMark() {
  return <span className="brand-mark" aria-hidden="true"><i /></span>;
}

export function Brand({ linked = true }: { linked?: boolean }) {
  const mark = <>
    {linked && <BrandMark />}
    <span className="brand-label">
      <span className="brand-name">Agora</span>
      <span className="brand-version">{agoraVersion}</span>
    </span>
  </>;
  return linked ? <a className="brand" href={home}>{mark}</a> : <span className="brand">{mark}</span>;
}
