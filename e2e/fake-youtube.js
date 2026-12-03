// A stand-in for YouTube's player script, served to the page in place of
// https://www.youtube.com/iframe_api. It has the calls the page uses and a
// clock of its own, and no video. It copies one habit of the real player that
// the page has to handle: moved before it has ever played, it starts playing.
(() => {
  const DURATION = 100;
  const players = [];
  class Player {
    constructor(element, options) {
      this.id = options.videoId;
      this.t = 0;
      this.since = 0;
      this.state = 5; // cued, never played
      this.rate = 1;
      this.box = document.createElement('div');
      this.box.dataset.fakePlayer = this.id;
      element.replaceWith(this.box);
      players.push(this);
      setTimeout(() => options.events?.onReady?.({ target: this }), 0);
    }
    getCurrentTime() {
      return this.state === 1 ? Math.min(DURATION, this.t + ((performance.now() - this.since) / 1000) * this.rate) : this.t;
    }
    getDuration() { return DURATION; }
    getPlayerState() { return this.state; }
    getPlaybackQuality() { return 'hd720'; }
    getVideoUrl() { return `https://www.youtube.com/watch?v=${this.id}`; }
    getVideoData() { return { video_id: this.id, title: 'A made-up cooking video' }; }
    loadVideoById({ startSeconds }) { this.t = startSeconds; this.playVideo(); }
    seekTo(seconds) {
      const never = this.state === 5 || this.state === -1;
      this.t = seconds;
      this.since = performance.now();
      if (never) this.state = 1; // the real player's habit
    }
    playVideo() { this.t = this.getCurrentTime(); this.since = performance.now(); this.state = 1; }
    pauseVideo() { this.t = this.getCurrentTime(); this.state = 2; }
    mute() {}
    setPlaybackRate(rate) { this.t = this.getCurrentTime(); this.since = performance.now(); this.rate = rate; }
    destroy() { this.box.remove(); players.splice(players.indexOf(this), 1); }
  }
  window.__fakePlayers = players;
  window.YT = { Player };
  window.onYouTubeIframeAPIReady?.();
})();
