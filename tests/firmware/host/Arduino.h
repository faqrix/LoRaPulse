#pragma once
#include <stdint.h>
#include <stddef.h>
#include <string>
#include <deque>
#include <string.h>
#include <stdlib.h>
#define F_CPU 16000000UL
#define A0 0
#define INPUT 0
#define WGM12 3
#define CS11 1
#define CS10 0
#define OCIE1A 1
#define _BV(x) (1<<(x))
extern uint8_t TCCR1A,TCCR1B,TIMSK1;
extern uint16_t TCNT1,OCR1A,adc;
extern uint32_t virtualMs;
inline uint32_t millis(){return virtualMs;}
inline uint16_t analogRead(int){return adc;}
inline void pinMode(int,int){}
struct FakeSerial {
 std::string output; std::deque<int> input;
 bool connected=true; int room=64;
 operator bool() const {return connected;}
 void begin(unsigned long){}
 int availableForWrite(){return room;}
 int available(){return input.size();}
 int read(){int c=input.front();input.pop_front();return c;}
 size_t write(const uint8_t* p,size_t n){output.append((const char*)p,n);return n;}
 size_t write(uint8_t c){output+=(char)c;return 1;}
 void feed(std::string s){for(char c:s)input.push_back(c);}
};
extern FakeSerial Serial,Serial1;
