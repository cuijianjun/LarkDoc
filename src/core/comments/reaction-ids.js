import { isEmojiGlyph } from '../emoji/identity'

// Keep the sprite catalog lazy while validating its IDs on both sides of the HTTP provider.
export const COMMENT_REACTION_IDS = Object.freeze([
  '2026_v1', 'alarm', 'angry', 'applaud_v2', 'awesomen_v2', 'basketball', 'beamingface_v1', 'bear',
  'beattheforefront_v1', 'beer', 'betrayed', 'blackface', 'blubber', 'blush', 'bomb', 'bubbletea',
  'bull', 'cake_v2', 'calf', 'candiedhaws', 'checkmark', 'chuckle', 'clap', 'cleaver_v3',
  'click_v2', 'clownface_v1', 'coffee_v2', 'coldsweat_v1', 'comfort', 'crazy', 'crossmark', 'cry',
  'cucumber_v3', 'delighted_v1', 'dizzy', 'done', 'drool', 'drowsy', 'drumstick', 'dull',
  'eatingfood_v2', 'eighteen', 'embarrassed', 'enough', 'errr', 'eyesclosed', 'facepalm',
  'fighton_v2', 'fingerheart_v2', 'fire', 'firecracker_v3', 'fireworks_v2', 'fistbump_v2',
  'fortune', 'frown', 'fullmoonface_v1', 'generalbusinesstrip_v2', 'generaldonotdisturb_v3',
  'generalinmeetingbusy_v2', 'generalmoonrest_v2', 'generalsun', 'generaltravellingcar',
  'generalworkfromhome', 'get_v3', 'gift', 'glance', 'gogogo_v4', 'grin', 'hammer_v1',
  'happydragon_v3', 'headset_v3', 'heart', 'heartbroken', 'hearts_v2', 'highfive_v2', 'hug',
  'hundred', 'husky', 'innocentsmile', 'irritated_v2', 'joyful', 'jubilantrabbit_v1', 'kiss',
  'laugh', 'lemon_v2', 'lgtm_v3', 'lips_v1', 'lol', 'lookdown', 'loudspeaker', 'love', 'luck',
  'mememe', 'minusone', 'money', 'mooncake_v2', 'moonrabbit_v2', 'movie_v1', 'music_v2', 'no_v3',
  'nosepick', 'ok_v2', 'okhand', 'okr', 'onesecond', 'onit_v1', 'party', 'partying_v1', 'pepper',
  'petrified', 'pin', 'plusone', 'poop', 'praise', 'proud', 'puke', 'pumpkin_v1', 'rainbowpuke_v2',
  'redpacket', 'roarforyou', 'rose', 'salute_v2', 'saluteface_v1', 'scowl', 'shake_v2', 'shhh',
  'shocked', 'showoff', 'shrug_v1', 'shy', 'sick', 'sigh', 'silent', 'sisiasyouwish_v1', 'skull',
  'slap', 'sleep', 'slight', 'smart', 'smile', 'smirk', 'smooch', 'smug', 'snowman', 'sob',
  'soccer', 'speechless', 'spitblood', 'status_privatemessage', 'statusbus', 'statusenjoylife',
  'statusflashofinspiration', 'statusinflight', 'statusreading', 'stickyriceballs', 'strive',
  'sweat', 'tears', 'tease', 'terror', 'thanks_v2', 'thanksface_v1', 'thanksholdingboard_v1',
  'thinking', 'thumbsdown_v2', 'thumbsup_v2', 'toasted', 'tongue', 'trick', 'trophy', 'tv_v1',
  'typing', 'vr', 'wail', 'wave', 'wavinghand_v1', 'what', 'whimper', 'wink', 'witty', 'wow',
  'wronged', 'xmashat', 'xmastree', 'yawn', 'yeah', 'yes_v2', 'youarethebest',
])

const reactionIds = new Set(COMMENT_REACTION_IDS)

export const isCommentReactionId = value => reactionIds.has(value)
export const isReactionEmoji = value => isCommentReactionId(value) || isEmojiGlyph(value)
export const isCommentThumbsUp = value => value === 'thumbsup_v2' || value === '👍'
