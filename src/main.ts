import './styles/reset.css';
import './styles/fonts.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/motion.css';
import './styles/prose.css';
import './styles/forced.css';
import './styles/print.css';
import { mount } from 'svelte';
import App from './App.svelte';
import { bootTheme } from './lib/theme/sync.svelte';

// Before the first frame: the theme that was showing last time.
bootTheme();

const app = mount(App, { target: document.getElementById('app')! });

export default app;
