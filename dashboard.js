document.addEventListener('DOMContentLoaded', () => {
    console.log('Krypt Dashboard Loaded');
    
    // Lógica para cambiar pestañas activas en el sidebar
    const links = document.querySelectorAll('.sidebar nav a');
    links.forEach(link => {
        link.addEventListener('click', function() {
            links.forEach(l => l.classList.remove('active'));
            this.classList.add('active');
        });
    });
});
