import { createApp } from 'vue';
import App from './App.vue';
import ReviewPage from './ReviewPage.vue';
import ImportPage from './ImportPage.vue';
import 'element-plus/dist/index.css';
import './style.css';
import './palette.css';
import './element-theme.css';

createApp(window.location.pathname === '/review' ? ReviewPage : window.location.pathname === '/import' ? ImportPage : App).mount('#app');
