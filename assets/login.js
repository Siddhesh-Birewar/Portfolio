'use strict';

const form = document.getElementById('totp-form');
const status = document.getElementById('auth-status');
const submit = form.querySelector('button[type="submit"]');

form.addEventListener('submit', async event => {
  event.preventDefault();
  submit.disabled = true;
  status.textContent = '';
  try {
    const response = await fetch('/auth/totp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': form.dataset.csrf },
      body: JSON.stringify({ code: form.elements.code.value })
    });
    if (response.ok) {
      window.location.replace('/admin');
      return;
    }
    const result = await response.json();
    status.textContent = result.error || 'Could not verify the code.';
  } catch {
    status.textContent = 'Could not verify the code. Try again.';
  } finally {
    submit.disabled = false;
  }
});
