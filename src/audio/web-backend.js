export function createWebAudioBackend() {
  return {
    createAudio(path) {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.src = path;
      return audio;
    },
  };
}
