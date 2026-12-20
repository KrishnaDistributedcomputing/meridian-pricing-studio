import styles from "./builder.module.css";

const paths: Record<string, string> = {
  vnet: "M7 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3M17 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3 M5 12h3m3 0h2m3 0h3 M8 12l4-5 4 5-4 5z",
  subnet: "M3 3h18v6H3zM3 15h7v6H3zM14 15h7v6h-7zM12 9v3M6.5 15v-3h11v3",
  save: "M4 3h13l4 4v14H3V3z M8 3v6h8V3 M7 21v-8h10v8",
  link: "M9.5 14.5l5-5M9 6l1.5-1.5a6 6 0 0 1 8.5 8.5L17 15M7 9l-2 2a6 6 0 0 0 8.5 8.5L15 18",
  vm: "M2 4h20v13H2z M9 17v3m6-3v3M6 20h12 M8 9l-2 2 2 2m8-4 2 2-2 2",
  disk: "M5 4h14l3 11v5H2v-5z M2 15h20 M6 17.5h.1m3 0h.1 M8 8h8 M7 11h10",
  sql: "M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0 M4 6v12c0 4 16 4 16 0V6 M4 12c0 4 16 4 16 0",
  blob: "M3 7h18l-2 14H5z M3 7V3h7l2 4 M7 12h10 M7 16h4",
  aks: "M12 2l9 5v10l-9 5-9-5V7z M3 7l9 5 9-5 M12 12v10 M7.5 4.5l9 5v5",
  app: "M2 4h20v16H2z M2 9h20 M5 6.5h.1m2.9 0h.1 M9 12l-3 2.5L9 17m6-5 3 2.5-3 2.5",
  monitor: "M3 3v18h18 M6 15l4-6 4 4 6-9 M16 4h4v4",
  network: "M9 3h6v5H9z M3 16h6v5H3z M15 16h6v5h-6z M6 16v-4h12v4 M12 8v4",
  catalog: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 17.5h7m-3.5-3.5v7",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0z M15 15l6 6",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  plus: "M12 5v14M5 12h14",
  back: "M20 12H4m6-6-6 6 6 6",
  sheet: "M5 2h10l4 4v16H5z M14 2v5h5 M8 11h8m-8 4h8m-8 4h5",
  download: "M12 3v12m-5-5 5 5 5-5 M4 15v5h16v-5",
  check: "M4 12l5 5L20 6",
};

export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}

export function ServiceIcon({ id }: { id: string }) {
  return <span className={styles.icon} data-kind={id}><Icon name={id} size={23} /></span>;
}
