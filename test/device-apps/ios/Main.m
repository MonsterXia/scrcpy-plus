// SPDX-License-Identifier: MIT
#import <UIKit/UIKit.h>
#import <CommonCrypto/CommonDigest.h>
#include <math.h>
@interface SPWindow : UIWindow
@property(nonatomic, weak) UILabel *proof;
@property(nonatomic) NSInteger hits;
@end
@implementation SPWindow
- (void)sendEvent:(UIEvent *)event {
  if (event.type == UIEventTypeTouches && self.proof) {
    for (UITouch *touch in event.allTouches) {
      if (touch.phase == UITouchPhaseBegan && touch.window == self) {
        CGPoint p = [touch locationInView:self.rootViewController.view];
        self.proof.text = [NSString
            stringWithFormat:@"Point %ld %ld %ld", (long)++self.hits, lround(p.x), lround(p.y)];
        break;
      }
    }
  }
  [super sendEvent:event];
}
@end

@interface SPViewController : UIViewController <UITextViewDelegate>
@property(nonatomic, strong) UILabel *titleText, *heart, *trace, *swipe, *landing, *local;
@property(nonatomic, strong) UIButton *browser, *opposite;
@property(nonatomic, strong) UITextView *input;
@property(nonatomic, strong) UIView *pulse;
@property(nonatomic, strong) UIButton *tap, *wide, *tall;

@property(nonatomic, strong) NSTimer *timer;
@property(nonatomic) NSInteger taps, beat, hits, scrolls;
@property(nonatomic) UIInterfaceOrientationMask desired;
@end

@implementation SPViewController
- (UILabel *)label:(NSString *)title {
  UILabel *v = [UILabel new];
  v.text = title;
  v.textAlignment = NSTextAlignmentCenter;
  v.font = [UIFont systemFontOfSize:17 weight:UIFontWeightMedium];
  v.textColor = [UIColor colorWithRed:0.05 green:0.18 blue:0.29 alpha:1];
  [self.view addSubview:v];
  return v;
}
- (UIButton *)button:(NSString *)name action:(SEL)action {
  UIButton *b = [UIButton buttonWithType:UIButtonTypeSystem];
  [b setTitle:name forState:UIControlStateNormal];
  [b addTarget:self action:action forControlEvents:UIControlEventTouchUpInside];
  b.backgroundColor = [UIColor colorWithWhite:1 alpha:1];
  b.layer.cornerRadius = 7;
  [self.view addSubview:b];
  return b;
}
- (UIInterfaceOrientationMask)supportedInterfaceOrientations {
  return self.desired ?: UIInterfaceOrientationMaskPortrait;
}
- (void)rotate:(UIInterfaceOrientationMask)mask {
  [self.input resignFirstResponder];
  self.desired = mask;
  [self setNeedsUpdateOfSupportedInterfaceOrientations];
  UIWindowSceneGeometryPreferencesIOS *g =
      [[UIWindowSceneGeometryPreferencesIOS alloc] initWithInterfaceOrientations:mask];
  [self.view.window.windowScene requestGeometryUpdateWithPreferences:g
                                                        errorHandler:^(NSError *error) {
                                                          self.trace.text = @"TURN ERROR";
                                                        }];
}
- (void)toWide {
  [self rotate:UIInterfaceOrientationMaskLandscapeLeft];
}
- (void)toOpposite {
  [self rotate:UIInterfaceOrientationMaskLandscapeRight];
}
- (void)toTall {
  [self rotate:UIInterfaceOrientationMaskPortrait];
}
- (void)count {
  [self.tap setTitle:[NSString stringWithFormat:@"Tap %ld", (long)++self.taps]
            forState:UIControlStateNormal];
}
- (void)swiped:(UISwipeGestureRecognizer *)recognizer {
  self.swipe.text = [NSString stringWithFormat:@"Scroll %ld", (long)++self.scrolls];
  NSString *dir = @"STILL";
  switch (recognizer.direction) {
    case UISwipeGestureRecognizerDirectionUp:
      dir = @"UP";
      break;
    case UISwipeGestureRecognizerDirectionDown:
      dir = @"DOWN";
      break;
    case UISwipeGestureRecognizerDirectionLeft:
      dir = @"LEFT";
      break;
    case UISwipeGestureRecognizerDirectionRight:
      dir = @"RIGHT";
      break;
    default:
      break;
  }
  self.trace.text = [@"Trace " stringByAppendingString:dir];
}
- (void)go {
  if (self.view.bounds.size.width >= self.view.bounds.size.height) return;
  [self.input becomeFirstResponder];
  [self updateFocus];
}
- (void)textViewDidBeginEditing:(UITextView *)view {
  [self updateFocus];
}
- (void)textViewDidEndEditing:(UITextView *)view {
  self.local.accessibilityLabel = nil;
  self.local.text = @"Focus OFF";
}
- (void)textViewDidChange:(UITextView *)view {
  self.trace.text = [NSString stringWithFormat:@"Trace edits %ld size %lu", (long)++self.hits,
                                               (unsigned long)self.input.text.length];
  [self updateFocus];
}
- (void)updateFocus {
  if (!self.input.isFirstResponder) {
    self.local.accessibilityLabel = nil;
    self.local.text = @"Focus OFF";
    return;
  }
  NSString *text = self.input.text;
  self.local.text = [NSString
      stringWithFormat:@"Focus ON %lu %lu %lu", (unsigned long)text.length,
                       (unsigned long)[text componentsSeparatedByString:@"\n"].count - 1,
                       (unsigned long)[text componentsSeparatedByString:@"\t"].count - 1];
  NSData *bytes = [text dataUsingEncoding:NSUTF8StringEncoding];
  unsigned char digest[CC_SHA256_DIGEST_LENGTH];
  CC_SHA256(bytes.bytes, (CC_LONG)bytes.length, digest);
  NSData *hash = [NSData dataWithBytes:digest length:sizeof(digest)];
  self.local.accessibilityLabel =
      [NSString stringWithFormat:@"%@ %@", self.local.text, [hash base64EncodedStringWithOptions:0]];
}
- (void)viewDidAppear:(BOOL)animated {
  [super viewDidAppear:animated];
  ((SPWindow *)self.view.window).proof = self.landing;
}
- (void)viewDidLoad {
  [super viewDidLoad];
  self.view.backgroundColor = [UIColor colorWithRed:.90 green:.96 blue:.99 alpha:1];

  self.titleText = [self label:@"SPProof iPhone"];
  self.tap = [self button:@"Tap 0" action:@selector(count)];

  self.wide = [self button:@"Wide" action:@selector(toWide)];
  self.tall = [self button:@"Tall" action:@selector(toTall)];
  self.heart = [self label:@"PULSE 0"];
  self.trace = [self label:@"Trace 0"];
  self.swipe = [self label:@"Scroll 0"];
  self.landing = [self label:@"Point 0 0 0"];
  self.local = [self label:@"Local ready"];
  self.browser = [self button:@"Type" action:@selector(go)];
  self.opposite = [self button:@"Right" action:@selector(toOpposite)];
  self.input = [UITextView new];
  self.input.font = [UIFont systemFontOfSize:16];
  self.input.delegate = self;
  self.input.text = @"SP";
  self.input.autocapitalizationType = UITextAutocapitalizationTypeNone;
  self.input.autocorrectionType = UITextAutocorrectionTypeNo;
  self.input.spellCheckingType = UITextSpellCheckingTypeNo;
  self.input.accessibilityIdentifier = @"SPCheckField";
  self.input.selectedRange = NSMakeRange(self.input.text.length, 0);
  [self.view addSubview:self.input];
  self.pulse = [UIView new];
  [self.view addSubview:self.pulse];
  for (NSNumber *n in @[
         @(UISwipeGestureRecognizerDirectionUp), @(UISwipeGestureRecognizerDirectionDown),
         @(UISwipeGestureRecognizerDirectionLeft), @(UISwipeGestureRecognizerDirectionRight)
       ]) {
    UISwipeGestureRecognizer *r =
        [[UISwipeGestureRecognizer alloc] initWithTarget:self action:@selector(swiped:)];
    r.direction = n.unsignedIntegerValue;
    [self.view addGestureRecognizer:r];
  }
  __weak SPViewController *weakSelf = self;
  self.timer = [NSTimer
      scheduledTimerWithTimeInterval:.42
                             repeats:YES
                               block:^(NSTimer *t) {
                                 SPViewController *v = weakSelf;
                                 if (!v) {
                                   [t invalidate];
                                   return;
                                 }
                                 v.beat = (v.beat + 1) % 10000;
                                 if (v.beat % 6 == 1)
                                   v.heart.text =
                                       [NSString stringWithFormat:@"PULSE %ld", (long)v.beat];
                                 v.pulse.backgroundColor = v.beat % 2 ? [UIColor systemBlueColor]
                                                                      : [UIColor systemTealColor];
                               }];
}
- (void)pressesBegan:(NSSet<UIPress *> *)presses withEvent:(UIPressesEvent *)event {
  self.trace.text = [NSString stringWithFormat:@"Trace %ld", (long)++self.hits];
  [super pressesBegan:presses withEvent:event];
}
- (void)viewDidLayoutSubviews {
  [super viewDidLayoutSubviews];
  CGRect r = self.view.safeAreaLayoutGuide.layoutFrame;
  CGFloat x = CGRectGetMinX(r) + 8, y = CGRectGetMinY(r) + 6, w = CGRectGetWidth(r) - 16;
  self.titleText.frame = CGRectMake(x, y, w, 30);
  y += 36;
  CGFloat cell = (w - 18) / 4;
  NSArray *buttons = @[ self.tap, self.opposite, self.wide, self.tall ];
  for (int i = 0; i < 4; i++)
    ((UIView *)buttons[i]).frame = CGRectMake(x + (cell + 6) * i, y, cell, 46);
  y += 51;
  self.trace.frame = CGRectMake(x, y, w / 3, 29);
  self.swipe.frame = CGRectMake(x + w / 3, y, w / 3, 29);
  self.heart.frame = CGRectMake(x + 2 * w / 3, y, w / 3, 29);
  y += 34;
  self.pulse.frame = CGRectMake(x, y, w, 14);
  y += 22;
  self.landing.frame = CGRectMake(x, y, w, 26);
  y += 29;
  self.browser.hidden = r.size.width >= r.size.height;
  self.local.hidden = self.browser.hidden;
  self.input.hidden = self.browser.hidden;

  self.local.frame = CGRectMake(x, y, w, 30);
  y += 34;
  self.input.frame = CGRectMake(x + 8, y, w - 16, 43);
  y += 53;
  self.browser.frame = CGRectMake(x + 8, y, w * .43, 44);
}
@end
@interface SPProbeScene : UIResponder <UIWindowSceneDelegate>
@property(nonatomic, strong) UIWindow *window;
@end
@implementation SPProbeScene
- (void)scene:(UIScene *)scene
    willConnectToSession:(UISceneSession *)sess
                 options:(UISceneConnectionOptions *)opts {
  self.window = [[SPWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
  self.window.rootViewController = [SPViewController new];
  [self.window makeKeyAndVisible];
}
- (void)sceneDidBecomeActive:(UIScene *)scene {
  UIApplication.sharedApplication.idleTimerDisabled = YES;
}
- (void)sceneWillResignActive:(UIScene *)scene {
  UIApplication.sharedApplication.idleTimerDisabled = NO;
}
@end
@interface SPProbeApp : UIResponder <UIApplicationDelegate>
@end
@implementation SPProbeApp
@end
int main(int argc, char *argv[]) {
  @autoreleasepool {
    return UIApplicationMain(argc, argv, nil, NSStringFromClass([SPProbeApp class]));
  }
}
