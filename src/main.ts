import { mount } from 'svelte';
import App from './App.svelte';
import './styles/app.css';
import { initializePwa } from './infrastructure/pwa/status.svelte';
mount(App, { target: document.getElementById('app')! });
initializePwa();
