#pragma once
#include <cstring>
struct FakeEEPROM {
 unsigned char data[1024]={};
 template<class T> void get(int at,T& dst){memcpy(&dst,data+at,sizeof(T));}
 template<class T> void put(int at,const T& src){memcpy(data+at,&src,sizeof(T));}
};
extern FakeEEPROM EEPROM;
