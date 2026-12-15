const paths = {
  edit_title: 'M3 5h8l10 10-6 6L3 9V5Zm4 3h.01',
  chat: 'M20.5 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.7-3.6a7.5 7.5 0 1 1 13.8-3.9Z',
  refresh: 'M20 10a8 8 0 0 0-14-4L3 9m0-5v5h5m-4 5a8 8 0 0 0 14 4l3-3m0 5v-5h-5',
  subscribe: 'M12 5v14M5 12h14',
  kick: 'M10 17l5-5-5-5m5 5H3m10-8h5a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3h-5',
  ban: 'M18.4 18.4 5.6 5.6M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  transfer_owner: 'm3 6 4 4 5-6 5 6 4-4-2 12H5L3 6Zm2 15h14',
  grant_admin: 'M12 22c4-2 8-6 8-12V5l-8-3-8 3v5c0 6 4 10 8 12Zm-3-10h6m-3-3v6',
  revoke_admin: 'M12 22c4-2 8-6 8-12V5l-8-3-8 3v5c0 6 4 10 8 12Zm-3-10h6',
  mute: 'M3 9h4l5-4v14l-5-4H3V9Zm13 1 5 5m0-5-5 5',
  unmute: 'M3 9h4l5-4v14l-5-4H3V9Zm13 0a4 4 0 0 1 0 6m3-8a7 7 0 0 1 0 10',
  game: 'M7.5 5.5h9c2.4 0 3.5 1.6 4 4l1.2 6.2c.6 3.2-2.5 4.2-4.1 2.4L15 15.5H9l-2.6 2.6c-1.6 1.8-4.7.8-4.1-2.4l1.2-6.2c.5-2.4 1.6-4 4-4Z M6 10.5h4m-2-2v4m7-1.5h.01M17.5 9h.01',
  upload: 'M12 15V3m-5 5 5-5 5 5M4 14v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5',
  download: 'M12 3v12m-5-5 5 5 5-5M4 14v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5',
  send: 'm22 2-7 20-4-9-9-4 20-7ZM22 2 11 13',
  invite: 'M15 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Zm7 1v6m-3-3h6',
  expand: 'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5',
  collapse: 'M3 8h5V3m13 5h-5V3M8 21v-5H3m13 5v-5h5',
  back: 'M20 12H4m7-7-7 7 7 7',
  remove: 'M3 6h18M9 6V3h6v3m-10 0 1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7',
  join: 'm9 5 11 7-11 7Z',
  close: 'm6 6 12 12M18 6 6 18',
};

export type IconName = keyof typeof paths;

export function ActionIcon({ icon, className }: { icon: IconName; className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={paths[icon]} />
  </svg>;
}

export function ChannelAction({ icon, label, hint, disabled, onClick, type = 'button', primary, danger }: {
  icon: IconName; label: string; disabled?: boolean;
  hint?: string;
  onClick?(): void; type?: 'button' | 'submit'; primary?: boolean; danger?: boolean;
}) {
  const appearance = primary ? 'primary' : danger || icon === 'ban' ? 'quiet danger-text' : 'quiet';
  const transferClass = icon === 'transfer_owner' ? ' transfer-owner' : '';
  return <button type={type} className={`channel-action square-action ${appearance}${transferClass}`} aria-label={label} title={hint ?? label}
    disabled={disabled} onClick={onClick}>
    <ActionIcon icon={icon} />
  </button>;
}
