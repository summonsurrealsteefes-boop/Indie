const imageDatabase = new Promise((resolve, reject) => {
  if (!('indexedDB' in window)) {
    reject(new Error('IndexedDB is unavailable.'));
    return;
  }

  const request = indexedDB.open('mossframe-image-library', 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore('images', { keyPath: 'key' });
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error || new Error('Could not open image storage.'));
  request.onblocked = () => reject(new Error('Image storage is blocked by another page.'));
});

const imageStorageStatus = document.createElement('p');
imageStorageStatus.className = 'image-storage-status';
imageStorageStatus.setAttribute('role', 'status');
imageStorageStatus.setAttribute('aria-live', 'polite');
imageStorageStatus.hidden = true;
document.body.append(imageStorageStatus);

const showImageStorageStatus = (message, state = 'success') => {
  imageStorageStatus.dataset.state = state;
  imageStorageStatus.textContent = message;
  imageStorageStatus.hidden = false;
};

const imageStorageKey = (input) => input.dataset.previewKey || input.dataset.previewTarget;

const saveImage = (key, file) => imageDatabase.then((database) => new Promise((resolve, reject) => {
  const transaction = database.transaction('images', 'readwrite');
  transaction.objectStore('images').put({ key, blob: file });
  transaction.oncomplete = resolve;
  transaction.onerror = () => reject(transaction.error || new Error('Could not save this image.'));
  transaction.onabort = () => reject(transaction.error || new Error('Image storage was interrupted.'));
}));

const restoreSavedImages = () => imageDatabase.then((database) => new Promise((resolve, reject) => {
  const transaction = database.transaction('images', 'readonly');
  const request = transaction.objectStore('images').getAll();
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error || new Error('Could not read saved images.'));
}));

const activeSlotImage = (slot) => {
  const images = [...slot.querySelectorAll('img')];
  return images.find((image) => image.classList.contains('is-active') && !image.hidden)
    || images.find((image) => !image.hidden && getComputedStyle(image).display !== 'none');
};

const updateFullscreenButton = (slot) => {
  const button = slot.closest('.image-slot-frame')?.querySelector('.image-fullscreen-button');
  if (!button) return;
  const image = activeSlotImage(slot);
  button.hidden = !image || !image.getAttribute('src');
  if (image) button.setAttribute('aria-label', `Open ${image.alt || 'image'} fullscreen`);
};

const displayImage = (preview, objectUrl, input) => {
  if (preview.dataset.objectUrl) URL.revokeObjectURL(preview.dataset.objectUrl);
  preview.src = objectUrl;
  preview.dataset.objectUrl = objectUrl;
  preview.dataset.userSelected = 'true';
  preview.hidden = false;

  const switcher = preview.closest('[data-dual-image-switcher]');
  if (switcher) {
    switcher.dataset.activeIndex = input.dataset.dualSlot;
    switcher.dataset.hasImages = 'true';
    switcher.querySelectorAll('img[id]').forEach((image) => {
      image.classList.toggle('is-active', image.id === preview.id);
    });
  }

  const tripleImage = document.querySelector(`[data-triple-image-switcher] img[id="${CSS.escape(preview.id)}"]`);
  if (tripleImage && input.dataset.tripleSlot !== undefined) {
    const tripleSwitcher = tripleImage.closest('[data-triple-image-switcher]');
    tripleSwitcher.dataset.activeIndex = input.dataset.tripleSlot;
    tripleSwitcher.querySelectorAll('img[id]').forEach((image) => {
      image.classList.toggle('is-active', image === tripleImage);
    });
    const overlay = input.closest('.triple-image-add');
    if (overlay) overlay.hidden = true;
  }

  const thumbnail = [...document.querySelectorAll('[data-carousel-thumb-for]')]
    .find((item) => item.dataset.carouselThumbFor === preview.id);
  if (thumbnail) {
    const thumbnailImage = thumbnail.querySelector('img');
    thumbnailImage.src = objectUrl;
    thumbnailImage.hidden = false;
  }

  const imageSlot = preview.closest('.image-slot');
  if (imageSlot) updateFullscreenButton(imageSlot);
};

document.addEventListener('change', (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.matches('input[data-preview-target]')) return;

  const file = input.files[0];
  const preview = document.getElementById(input.dataset.previewTarget);
  if (!file) return;
  if (!preview) {
    console.error(`Image preview target "${input.dataset.previewTarget}" was not found.`);
    showImageStorageStatus('This image slot is unavailable. Please reload the page and try again.', 'error');
    return;
  }
  if (!file.type.startsWith('image/')) {
    input.value = '';
    showImageStorageStatus('Please choose an image file.', 'error');
    return;
  }

  displayImage(preview, URL.createObjectURL(file), input);
  saveImage(imageStorageKey(input), file).then(() => {
    showImageStorageStatus('Image saved in this browser. It will still be here after you refresh this page.');
  }).catch((error) => {
    console.error('Could not save the selected image in this browser.', error);
    showImageStorageStatus('The image is previewed, but could not be saved in this browser. Check browser storage and try again.', 'error');
  });
});

restoreSavedImages().then((savedImages) => {
  const inputsByKey = new Map(
    [...document.querySelectorAll('input[data-preview-target]')]
      .map((input) => [imageStorageKey(input), input])
  );
  savedImages.forEach(({ key, blob }) => {
    const input = inputsByKey.get(key);
    const preview = input && document.getElementById(input.dataset.previewTarget);
    if (!input || !preview || !(blob instanceof Blob)) return;
    displayImage(preview, URL.createObjectURL(blob), input);
  });
}).catch((error) => {
  console.error('Could not restore saved images from this browser.', error);
  showImageStorageStatus('Previously saved images could not be loaded from this browser. Check browser storage settings.', 'error');
});

document.querySelectorAll('[data-dual-image-switcher]').forEach((switcher) => {
  const images = [...switcher.querySelectorAll('img[id]')];
  const inputs = [...switcher.querySelectorAll('input[data-dual-slot]')];

  const switchImage = () => {
    const missingIndex = images.findIndex((image) => image.hidden);
    if (missingIndex !== -1) {
      inputs[missingIndex].click();
      return;
    }

    const nextIndex = (Number(switcher.dataset.activeIndex) + 1) % images.length;
    switcher.dataset.activeIndex = String(nextIndex);
    images.forEach((image, index) => image.classList.toggle('is-active', index === nextIndex));
    updateFullscreenButton(switcher);
  };

  switcher.addEventListener('click', switchImage);
  switcher.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    switchImage();
  });
});

document.querySelectorAll('[data-triple-image-switcher]').forEach((switcher) => {
  const images = [...switcher.querySelectorAll('img[id]')];
  const switchImage = () => {
    const availableImages = images.filter((image) => !image.hidden);
    if (availableImages.length < 2) return;
    const activeIndex = Number(switcher.dataset.activeIndex || 0);
    const currentPosition = availableImages.findIndex((image) => image.id === images[activeIndex]?.id);
    const nextImage = availableImages[(currentPosition + 1) % availableImages.length];
    const nextIndex = images.indexOf(nextImage);
    switcher.dataset.activeIndex = String(nextIndex);
    images.forEach((image, index) => image.classList.toggle('is-active', index === nextIndex));
    updateFullscreenButton(switcher);
  };

  switcher.addEventListener('click', switchImage);
  switcher.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    switchImage();
  });
});

document.querySelectorAll('[data-carousel]').forEach((carousel) => {
  const track = carousel.querySelector('.image-track');
  const thumbnails = carousel.querySelector('.carousel-thumbnails');
  const status = carousel.querySelector('.carousel-status');
  const getSlides = () => [...track.querySelectorAll('.image-slide')];
  const getThumbnails = () => thumbnails
    ? [...thumbnails.querySelectorAll('[data-carousel-index]')]
    : [];
  let activeIndex = 0;
  let touchStartX = 0;

  const showSlide = (index) => {
    const slides = getSlides();
    const indicators = getThumbnails();
    if (!slides.length) return;
    activeIndex = (index + slides.length) % slides.length;
    track.style.transform = `translateX(-${activeIndex * 100}%)`;
    if (status) status.textContent = `${activeIndex + 1} / ${slides.length}`;
    indicators.forEach((indicator, indicatorIndex) => {
      indicator.setAttribute('aria-pressed', String(indicatorIndex === activeIndex));
    });
  };

  carousel.querySelector('[data-carousel-prev]')?.addEventListener('click', () => showSlide(activeIndex - 1));
  carousel.querySelector('[data-carousel-next]')?.addEventListener('click', () => showSlide(activeIndex + 1));
  getThumbnails().forEach((indicator) => {
    indicator.addEventListener('click', () => showSlide(Number(indicator.dataset.carouselIndex)));
  });
  carousel.addEventListener('keydown', (event) => {
    if (event.target.matches('input, button')) return;
    if (event.key === 'ArrowLeft') showSlide(activeIndex - 1);
    if (event.key === 'ArrowRight') showSlide(activeIndex + 1);
  });
  carousel.addEventListener('touchstart', (event) => {
    touchStartX = event.changedTouches[0].clientX;
  }, { passive: true });
  carousel.addEventListener('touchend', (event) => {
    const distance = event.changedTouches[0].clientX - touchStartX;
    if (Math.abs(distance) < 40) return;
    showSlide(activeIndex + (distance < 0 ? 1 : -1));
  }, { passive: true });
});

document.querySelectorAll('[data-separate-gallery]').forEach((gallery) => {
  const addButton = gallery.closest('.separate-image-section')?.querySelector('[data-separate-add]') || null;
  const storageKey = 'sith-edition-extra-window-count-v4';

  // Additional gallery windows remain optional; the file-picker upload tiles are permanently visible.
  const addWindow = (persistCount = true) => {
    if (gallery.children.length >= 48) return;
    const number = gallery.children.length + 1;
    const suffix = String(number).padStart(2, '0');
    const previewId = `sith-extra-${suffix}`;

    const preview = document.createElement('img');
    preview.id = previewId;
    preview.alt = `Sith Edition additional image ${number}`;
    preview.hidden = true;

    const prompt = document.createElement('span');
    prompt.className = 'circle-image-placeholder';
    prompt.setAttribute('aria-hidden', 'true');
    prompt.textContent = '+';

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.dataset.previewTarget = previewId;
    input.setAttribute('aria-label', `Choose Sith Edition image ${number}`);

    const slot = document.createElement('label');
    slot.className = 'image-slot circle-image-slot';
    slot.append(preview, prompt, input);

    const windowElement = document.createElement('div');
    windowElement.className = 'separate-image-window';
    windowElement.append(slot);
    windowElement.style.setProperty('--scatter-x', `${Math.round(Math.random() * 36 - 18)}px`);
    windowElement.style.setProperty('--scatter-y', `${Math.round(Math.random() * 44 - 22)}px`);
    windowElement.style.setProperty('--scatter-rotation', `${(Math.random() * 8 - 4).toFixed(1)}deg`);
    windowElement.style.setProperty('--circle-size', `${Math.round(130 + Math.random() * 100)}px`);
    const insertionIndex = Math.floor(Math.random() * (gallery.children.length + 1));
    gallery.insertBefore(windowElement, gallery.children[insertionIndex] || null);

    if (persistCount) {
      try {
        localStorage.setItem(storageKey, String(gallery.children.length));
      } catch {}
    }
  };

  const scatterWindows = () => {
    const windows = [...gallery.children];
    for (let index = windows.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [windows[index], windows[swapIndex]] = [windows[swapIndex], windows[index]];
    }
    windows.forEach((windowElement) => {
      windowElement.style.setProperty('--scatter-x', `${Math.round(Math.random() * 36 - 18)}px`);
      windowElement.style.setProperty('--scatter-y', `${Math.round(Math.random() * 44 - 22)}px`);
      windowElement.style.setProperty('--scatter-rotation', `${(Math.random() * 8 - 4).toFixed(1)}deg`);
      windowElement.style.setProperty('--circle-size', `${Math.round(130 + Math.random() * 100)}px`);
      gallery.append(windowElement);
    });
  };

  if (addButton) {
    addButton.addEventListener('click', () => addWindow());
  }

  try {
    const savedCount = Number.parseInt(localStorage.getItem(storageKey), 10);
    const targetCount = Math.min(Math.max(Number.isFinite(savedCount) ? savedCount : gallery.children.length, gallery.children.length), 48);
    while (gallery.children.length < targetCount) addWindow(false);
    localStorage.setItem(storageKey, String(gallery.children.length));
  } catch {}
  scatterWindows();
});

const fullscreenDialog = document.createElement('dialog');
fullscreenDialog.className = 'image-fullscreen-dialog';
fullscreenDialog.setAttribute('aria-label', 'Fullscreen image preview');

const fullscreenCloseButton = document.createElement('button');
fullscreenCloseButton.className = 'image-fullscreen-close';
fullscreenCloseButton.type = 'button';
fullscreenCloseButton.textContent = 'Close';
fullscreenCloseButton.setAttribute('aria-label', 'Close fullscreen image');

const fullscreenImage = document.createElement('img');
fullscreenDialog.append(fullscreenCloseButton, fullscreenImage);
document.body.append(fullscreenDialog);

window.openImageFullscreen = (image) => {
  if (!(image instanceof HTMLImageElement) || image.hidden || !image.src) return;
  fullscreenImage.src = image.currentSrc || image.src;
  fullscreenImage.alt = image.alt;
  fullscreenDialog.showModal();
};

fullscreenCloseButton.addEventListener('click', () => fullscreenDialog.close());
fullscreenDialog.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') fullscreenDialog.close();
});
fullscreenDialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  fullscreenDialog.close();
});
fullscreenDialog.addEventListener('click', (event) => {
  if (event.target === fullscreenDialog) fullscreenDialog.close();
});
fullscreenDialog.addEventListener('close', () => { fullscreenImage.src = ''; });

const addFullscreenButton = (slot) => {
  if (slot.closest('.image-slot-frame')) return;
  const images = [...slot.querySelectorAll('img')];
  if (images.length === 0) return;

  const frame = document.createElement('div');
  frame.className = 'image-slot-frame';
  slot.replaceWith(frame);
  frame.append(slot);

  const button = document.createElement('button');
  button.className = 'image-fullscreen-button';
  button.type = 'button';
  button.textContent = '⛶';
  button.title = 'Open image fullscreen';
  button.addEventListener('click', () => {
    const activeImage = activeSlotImage(slot);
    if (activeImage) {
      window.openImageFullscreen(activeImage);
    }
  });
  frame.append(button);
  updateFullscreenButton(slot);
};

document.querySelectorAll('.image-slot').forEach(addFullscreenButton);
new MutationObserver((mutations) => {
  mutations.forEach((mutation) => {
    mutation.addedNodes.forEach((node) => {
      if (!(node instanceof Element)) return;
      if (node.matches('.image-slot')) addFullscreenButton(node);
      node.querySelectorAll('.image-slot').forEach(addFullscreenButton);
    });
  });
}).observe(document.body, { childList: true, subtree: true });
