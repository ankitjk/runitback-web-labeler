import { describe, expect, it } from 'vitest';
import { videoId, watchUrl } from './youtube';

describe('YouTube addresses', () => {
  it.each([
    'abcDEF12_-5',
    'https://www.youtube.com/watch?v=abcDEF12_-5',
    'https://www.youtube.com/watch?t=10&v=abcDEF12_-5&list=x',
    'youtube.com/watch?v=abcDEF12_-5',
    'https://m.youtube.com/watch?v=abcDEF12_-5',
    'https://youtu.be/abcDEF12_-5?t=5',
    'https://www.youtube.com/embed/abcDEF12_-5',
    'https://www.youtube.com/shorts/abcDEF12_-5',
    '  https://www.youtube.com/live/abcDEF12_-5  ',
  ])('finds the id in %j', (address) => {
    expect(videoId(address)).toBe('abcDEF12_-5');
  });

  it.each(['', 'hello', 'https://example.com/watch?v=abcDEF12_-5', 'https://www.youtube.com/watch?v=short', 'https://www.youtube.com/watch?v=abcDEF12_-5X', 'https://youtube.com.evil.example/watch?v=abcDEF12_-5'])(
    'finds none in %j',
    (address) => {
      expect(videoId(address)).toBeNull();
    },
  );

  it('builds the watch address', () => {
    expect(watchUrl('abcDEF12_-5')).toBe('https://www.youtube.com/watch?v=abcDEF12_-5');
  });
});
