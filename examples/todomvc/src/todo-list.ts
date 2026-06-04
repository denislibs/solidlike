import { html, css } from '@flint/core';
import { Component, FlintElement, input, output } from '@flint/element';
import type { Todo, Filter } from './types.js';
import { TodoItem } from './todo-item.js';
@Component({
  selector: 'todo-list',
  styles: css`
    :host { display: block; }
    ul { list-style: none; padding: 0; margin: 0; }
    li { padding: 4px 0; border-bottom: 1px solid #eee; }
  `,
})
export class TodoList extends FlintElement {
  todos = input<Todo[]>([]);
  filter = input<Filter>('all');
  toggle = output<number>();
  remove = output<number>();

  private filtered() {
    const all = this.todos.value;
    const f = this.filter.value;
    return f === 'all' ? all : f === 'active' ? all.filter(t => !t.done) : all.filter(t => t.done);
  }

  protected override render() {
    return html`
      <ul>
        ${() => this.filtered().map(t => html`
          <li>
            <todo-item
              key=${t.id}
              .text=${t.text}
              .done=${t.done}
              @toggle=${() => this.toggle.emit(t.id)}
              @remove=${() => this.remove.emit(t.id)}
            ></todo-item>
          </li>`)}
      </ul>`;
  }
}
