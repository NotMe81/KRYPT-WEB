document.addEventListener('DOMContentLoaded', () => {
    const sid = localStorage.getItem('sid');
    const userDisplay = document.getElementById('user-display');
    const btnLogout = document.getElementById('btn-logout');

    if (!sid) {
        window.location.href = 'index.html';
        return;
    }

    userDisplay.textContent = `User_${sid.substring(0, 5)}...`;

    const navItems = document.querySelectorAll('.nav-item');
    const views = document.querySelectorAll('.content-view');

    navItems.forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            const target = item.getAttribute('data-target');

            navItems.forEach(i => i.classList.remove('active'));
            item.classList.add('active');

            views.forEach(view => {
                view.classList.remove('active');
                if (view.id === target) {
                    view.classList.add('active');
                }
            });
        });
    });

    btnLogout.addEventListener('click', () => {
        localStorage.removeItem('sid');
        window.location.href = 'index.html';
    });

    async function validateSession() {
        try {
            const response = await fetch(`/payload/${sid}`);
            if (!response.ok) throw new Error('Session expired');
            console.log('Session validated');
        } catch (err) {
            localStorage.removeItem('sid');
            window.location.href = 'index.html';
        }
    }

    validateSession();
});

function copyCommand() {
    const code = document.querySelector('.command-box code').innerText;
    navigator.clipboard.writeText(code).then(() => {
        const btn = document.querySelector('.btn-copy');
        btn.textContent = 'Copied!';
        setTimeout(() => btn.textContent = 'Copy', 2000);
    });
}
