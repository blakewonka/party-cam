import '../styles.css'; // first: the components' own styles must come after Tailwind's base
import { createRoot } from 'react-dom/client';
import { followDeviceTheme } from '../ui/theme.ts';
import { DashboardPage } from './DashboardPage.tsx';

followDeviceTheme();

createRoot(document.getElementById('root')!).render(<DashboardPage />);
