import '../styles.css'; // first: the components' own styles must come after Tailwind's base
import { createRoot } from 'react-dom/client';
import { followDeviceTheme } from '../ui/theme.ts';
import { HomePage } from './HomePage.tsx';

followDeviceTheme();
createRoot(document.getElementById('root')!).render(<HomePage />);
