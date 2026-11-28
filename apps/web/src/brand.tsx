export const home = import.meta.env.BASE_URL;

export function Brand() {
  return <a className="brand" href={home}><span className="brand-mark" aria-hidden="true"><i /></span>Agora</a>;
}
