import '../styles.css'; // first: the components' own styles must come after Tailwind's base
import { createRoot } from 'react-dom/client';
import { applyDocumentTheme } from '@openai/apps-sdk-ui/theme';
import { DashboardPage } from './DashboardPage.tsx';

const dark = matchMedia('(prefers-color-scheme: dark)');
const follow = () => applyDocumentTheme(dark.matches ? 'dark' : 'light');
follow();
dark.addEventListener('change', follow);

createRoot(document.getElementById('root')!).render(<DashboardPage />);
