import styles from './modal-overlay.module.css';

type TModalOverlayProps = {
  onClick: () => void;
};

export const ModalOverlay = ({ onClick }: TModalOverlayProps): React.JSX.Element => (
  <div
    data-testid="modal-overlay"
    className={styles.overlay}
    onMouseDown={(event) => {
      // Клик по фону незакрываемого окна не должен уводить фокус на body.
      event.preventDefault();
    }}
    onClick={onClick}
    aria-hidden="true"
  />
);
