// Fake `@minecraft/server-ui`. Forms never render. Each `show()` resolves with
// the next queued response, so a test can drive the `.then(...)` branch.

const shown = [];
let queue = [];

function nextResponse() {
   if (queue.length > 0) return queue.shift();
   return { canceled: true, cancelationReason: 'UserBusy' };
}

class BaseForm {
   constructor(kind) {
      this.kind = kind;
      this.titleText = '';
      this.bodyText = '';
      this.buttons = [];
      this.fields = [];
   }
   title(text) {
      this.titleText = text;
      return this;
   }
   body(text) {
      this.bodyText = text;
      return this;
   }
   button(text, icon) {
      this.buttons.push({ text, icon });
      return this;
   }
   label(text) {
      this.fields.push({ type: 'label', text });
      return this;
   }
   divider() {
      this.fields.push({ type: 'divider' });
      return this;
   }
   header(text) {
      this.fields.push({ type: 'header', text });
      return this;
   }
   submitButton(text) {
      this.submitText = text;
      return this;
   }
   slider(label, min, max, step, value) {
      this.fields.push({ type: 'slider', label, min, max, step, value });
      return this;
   }
   dropdown(label, options, index) {
      this.fields.push({ type: 'dropdown', label, options, index });
      return this;
   }
   textField(label, placeholder, value) {
      this.fields.push({ type: 'textField', label, placeholder, value });
      return this;
   }
   toggle(label, value) {
      this.fields.push({ type: 'toggle', label, value });
      return this;
   }
   show() {
      shown.push(this);
      return Promise.resolve(nextResponse());
   }
}

export class ActionFormData extends BaseForm {
   constructor() {
      super('action');
   }
}

export class MessageFormData extends BaseForm {
   constructor() {
      super('message');
   }
   button1(text) {
      return this.button(text);
   }
   button2(text) {
      return this.button(text);
   }
}

export class ModalFormData extends BaseForm {
   constructor() {
      super('modal');
   }
}

export const FormCancelationReason = Object.freeze({
   UserBusy: 'UserBusy',
   UserClosed: 'UserClosed',
});

export const __test = {
   shown,
   queueResponse(response) {
      queue.push(response);
   },
   reset() {
      shown.length = 0;
      queue = [];
   },
};
