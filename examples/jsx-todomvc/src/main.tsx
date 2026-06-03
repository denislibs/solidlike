import { render } from '@flint/core';
import '@flint/dom-runtime';
import { TodoApp } from './app.js';
import { TodoStore } from './services/todo.store.js';
import { ThemeService } from './services/theme.service.js';

const root = document.getElementById('app') ?? document.body;
render(() => <TodoApp />, root, {
  providers: [TodoStore, ThemeService],
});
