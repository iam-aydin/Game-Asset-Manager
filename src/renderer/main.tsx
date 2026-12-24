import React from 'react';
import { createRoot } from 'react-dom/client';
import { MantineProvider, Tooltip, createTheme } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import { App } from './App';
import { ContextMenuWindow } from './components/ContextMenuWindow';
import { TOOLTIP_PROPS } from './components/Glasseffect';

import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import './styles.css';
import '@fontsource-variable/montserrat';
import '@fontsource-variable/oswald';
import '@fontsource/bebas-neue';

const theme = createTheme({
  primaryColor: 'indigo',
  defaultRadius: 'sm',
  components: {
    // Every tooltip in the app: 2s hover delay, small, no arrow.
    // Both Glasseffect.tsx and NormalLook.tsx export the same TOOLTIP_PROPS.
    Tooltip: Tooltip.extend({ defaultProps: TOOLTIP_PROPS })
  }
});

// The mini player's right-click menu runs in its own window and loads this same page with #ctx-menu.
const isCtxMenu = window.location.hash.startsWith('#ctx-menu');
import { CoverWindowHost } from './components/CoverWindow';

const container = document.getElementById('root');
if (!container) throw new Error('Root container missing');
createRoot(container).render(
  <React.StrictMode>
    <MantineProvider theme={theme} defaultColorScheme="dark">
      {isCtxMenu ? (
        <ContextMenuWindow />
      ) : (
        <>
          <Notifications position="bottom-right" />
          <App />
          <CoverWindowHost />
        </>
      )}    </MantineProvider>
  </React.StrictMode>
);