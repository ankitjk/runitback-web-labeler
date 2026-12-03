import { describe, expect, it } from 'vitest';
import { bareId, videoId, watchUrl } from './youtube';

describe('YouTube addresses', () => {
  it.each([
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

  it.each(['', 'hello', 'abcDEF12_-5', 'https://example.com/watch?v=abcDEF12_-5', 'https://www.youtube.com/watch?v=short', 'https://www.youtube.com/watch?v=abcDEF12_-5X', 'https://youtube.com.evil.example/watch?v=abcDEF12_-5'])(
    'finds none in %j',
    (address) => {
      expect(videoId(address)).toBeNull();
    },
  );

  it('knows an id on its own, which is not an address', () => {
    expect(bareId(' abcDEF12_-5 ')).toBe(true);
    expect(videoId('abcDEF12_-5')).toBeNull();
    expect(videoId(watchUrl('abcDEF12_-5'))).toBe('abcDEF12_-5');
    for (const no of ['', 'short', 'https://youtu.be/abcDEF12_-5', 'abcDEF12_-5X']) expect(bareId(no)).toBe(false);
  });

  it('builds the watch address', () => {
    expect(watchUrl('abcDEF12_-5')).toBe('https://www.youtube.com/watch?v=abcDEF12_-5');
  });
});
