function toggleCatModal(id) {
    if (window.innerWidth <= 768) {
        const modal = document.getElementById(id);
        if (modal) {
            modal.classList.toggle('active');
            if (modal.classList.contains('active')) {
                document.body.style.overflow = 'hidden';
            } else {
                document.body.style.overflow = '';
            }
        }
    }
}

document.querySelectorAll('[data-cat-toggle]').forEach((el) => {
    el.addEventListener('click', () => toggleCatModal(el.dataset.catToggle));
});
