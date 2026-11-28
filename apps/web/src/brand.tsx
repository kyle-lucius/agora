export const home = import.meta.env.BASE_URL;
declare const __AGORA_VERSION__: string;
export const agoraVersion = __AGORA_VERSION__;

export function Brand() {
  return <a className="brand" href={home}>
    <span className="brand-mark" aria-hidden="true"><i /></span>
    Agora <span className="brand-version">{agoraVersion}</span>
  </a>;
}
