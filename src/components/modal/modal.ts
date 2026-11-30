export function openModal(el: HTMLElement): void {
  el.classList.add('ui-modal--open');
  el.setAttribute('aria-hidden', 'false');
  // open at the top: focusing a button low in a tall modal would scroll its title out of view (the end screen on a phone)
  el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
}

export function closeModal(el: HTMLElement): void {
  el.classList.remove('ui-modal--open');
  el.setAttribute('aria-hidden', 'true');
}
