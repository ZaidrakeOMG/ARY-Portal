const form = document.getElementById('loginForm') as HTMLFormElement;
const emailInput = document.getElementById('email') as HTMLInputElement;
const passwordInput = document.getElementById('password') as HTMLInputElement;
const msg = document.getElementById('msg') as HTMLElement;

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  msg.textContent = 'Verificando...';

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: emailInput.value,
        password: passwordInput.value,
      }),
    });

    const data = await res.json();

    if (!res.ok) {
      msg.textContent = data.msg || 'Credenciales incorrectas';
      return;
    }

    localStorage.setItem('token', data.token);
    localStorage.setItem('user', JSON.stringify(data.user));

    msg.textContent = `Bienvenido ${data.user.nombre}`;
    setTimeout(() => {
      window.location.href = '/dashboard.html';
    }, 1000);
  } catch (err) {
    console.error(err);
    msg.textContent = 'Error de conexión con el servidor';
  }
});
