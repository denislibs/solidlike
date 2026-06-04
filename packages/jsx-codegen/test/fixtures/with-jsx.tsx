// Fixture: class with a Component decorator using JSX and declared imports.
import { Component } from '@flint/element';
import { MyButton } from './button.js';
import { MyIcon } from './icon.js';

@Component({
  selector: 'app-toolbar',
  imports: [MyButton, MyIcon],
})
export class AppToolbar {
  render() {
    return (
      <div class="toolbar">
        <my-button label="Save" />
        <my-icon name="star" />
        <span>plain html doesn't count</span>
      </div>
    );
  }
}
