import styles from "./brand-name.module.css";

/** Keep the release status visible on small screens and without hover. */
export function BrandName() {
  return (
    <span className={styles.name}>
      <b>Meridian</b>
      <strong>Beta</strong>
      <small>Cost Management &amp; Governance</small>
    </span>
  );
}
