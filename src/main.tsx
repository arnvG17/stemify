import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './ui/styles.css';
import './ui/responsive.css';
import './ui/light.css';
import { IconContext } from '@phosphor-icons/react';
import { InertialScroll } from './ui/InertialScroll';
createRoot(document.getElementById('root')!).render(<IconContext.Provider value={{ weight: 'duotone' }}><InertialScroll /><App /></IconContext.Provider>);
