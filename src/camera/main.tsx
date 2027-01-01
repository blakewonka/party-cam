import '../styles.css'; // first: the components' own styles must come after Tailwind's base
import { createRoot } from 'react-dom/client';
import { CameraPage } from './CameraPage.tsx';

createRoot(document.getElementById('root')!).render(<CameraPage />);
