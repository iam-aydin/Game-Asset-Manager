import type { ReactNode, RefObject } from 'react';
import { Modal, type ModalProps } from '@mantine/core';
import { librariesPanel, preferencesPanel } from '../util/panel-flag';
import { useAnchoredModal } from './anchoredModal';
import { PreferencesModal } from './PreferencesModal';

type PrefsProps = Omit<Parameters<typeof PreferencesModal>[0], 'opened' | 'onClose'>;

export function PreferencesHost(props: PrefsProps) {
  const opened = preferencesPanel.use();
  return <PreferencesModal {...props} opened={opened} onClose={() => preferencesPanel.set(false)} />;
}

export function LibrariesHost({
  buttonRef,
  children,
  ...props
}: Omit<ModalProps, 'opened' | 'onClose'> & { buttonRef: RefObject<HTMLElement>; children: ReactNode }) {
  const opened = librariesPanel.use();
  const placement = useAnchoredModal(buttonRef, opened, 'left');
  return (
    <Modal {...props} {...placement} opened={opened} onClose={() => librariesPanel.set(false)}>
      {children}
    </Modal>
  );
}
