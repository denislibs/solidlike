// Fixture: uses <my-button> in JSX but doesn't list it in imports.
import { Component } from '@flint/element';
import { MyIcon } from './icon.js';

@Component({
  selector: 'app-broken',
  imports: [MyIcon],  // missing MyButton
})
export class AppBroken {
  render() {
    return (
      <div>
        <my-icon name="alert" />
        <my-button label="Click" />
      </div>
    );
  }
}
